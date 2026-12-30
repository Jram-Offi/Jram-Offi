param(
  [string]$ImagePath = "assets/avatar.jpg",
  [string]$OutPath = "assets/avatar-holo.png",
  [int]$Width = 600,
  [int]$Height = 720
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$resolvedImg = (Resolve-Path $ImagePath).Path
$srcBmp = [System.Drawing.Bitmap]::new($resolvedImg)

try {
  $srcW = $srcBmp.Width
  $srcH = $srcBmp.Height

  # Match SVG preserveAspectRatio="xMidYMin slice" inside Width x Height
  $scale = [Math]::Max($Width / $srcW, $Height / $srcH)
  $visW = $Width / $scale
  $visH = $Height / $scale
  $offsetX = ($srcW - $visW) / 2.0
  $offsetY = 0.0

  # Working grids (600x720 direct 1:1 sampling for crisp detail)
  $total = $Width * $Height
  $lum = New-Object 'double[]' $total
  $fgMask = New-Object 'double[]' $total

  for ($y = 0; $y -lt $Height; $y++) {
    $sy = [Math]::Max(0, [Math]::Min($srcH - 1, [int][Math]::Round($offsetY + ($y / [double]$Height) * $visH)))
    $rowBase = $y * $Width
    for ($x = 0; $x -lt $Width; $x++) {
      $sx = [Math]::Max(0, [Math]::Min($srcW - 1, [int][Math]::Round($offsetX + ($x / [double]$Width) * $visW)))
      $c = $srcBmp.GetPixel($sx, $sy)
      $l = 0.299 * $c.R + 0.587 * $c.G + 0.114 * $c.B
      $lum[$rowBase + $x] = $l

      # Separate subject (skin, hair, neutral black blazer, mic) from blue-tinted studio navy backdrop
      $blueExcess = $c.B - $c.R
      $isStudioBg = ($c.R -lt 26 -and $c.G -lt 38 -and $blueExcess -gt 10)
      if ($isStudioBg) {
        $fgMask[$rowBase + $x] = 0.0
      } else {
        # Smooth foreground confidence
        $fgMask[$rowBase + $x] = [Math]::Min(1.0, [Math]::Max(0.0, (16.0 - $blueExcess) / 14.0 + ($c.R / 45.0)))
      }
    }
  }

  $outBmp = [System.Drawing.Bitmap]::new($Width, $Height, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($outBmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAlias
  $g.Clear([System.Drawing.Color]::FromArgb(255, 4, 7, 13))

  # Ultra-subtle moody volumetric glow only over torso/neck area
  $glowPath = [System.Drawing.Drawing2D.GraphicsPath]::new()
  $glowPath.AddEllipse(140, 260, 320, 380)
  $pgb = [System.Drawing.Drawing2D.PathGradientBrush]::new($glowPath)
  $pgb.CenterColor = [System.Drawing.Color]::FromArgb(26, 120, 185, 255)
  $pgb.SurroundColors = @([System.Drawing.Color]::FromArgb(0, 4, 7, 13))
  $g.FillPath($pgb, $glowPath)
  $pgb.Dispose()
  $glowPath.Dispose()

  # 1) Smooth holographic topographic contour ribbons over shoulders / blazer (bottom region)
  $contourPen = [System.Drawing.Pen]::new([System.Drawing.Color]::White, 1.3)
  $contourGlowPen = [System.Drawing.Pen]::new([System.Drawing.Color]::White, 3.6)
  for ($band = 0; $band -lt 16; $band++) {
    $baseY = 435.0 + $band * 19.0
    $pts = New-Object System.Collections.Generic.List[System.Drawing.PointF]
    for ($x = 20; $x -le ($Width - 20); $x += 6) {
      $gy = [Math]::Max(2, [Math]::Min($Height - 3, [int]$baseY))
      $v = [Math]::Min(52.0, $lum[$gy * $Width + $x])
      $disp = [Math]::Sin($x * 0.022 + $band * 0.85) * 14.0 + [Math]::Cos($x * 0.048 - $band * 0.4) * 7.0 - ($v * 0.18)
      $py = $baseY + $disp
      $pts.Add([System.Drawing.PointF]::new([float]$x, [float]$py))
    }

    for ($i = 0; $i -lt ($pts.Count - 1); $i++) {
      $p1 = $pts[$i]
      $p2 = $pts[$i + 1]
      $sx = [Math]::Max(0, [Math]::Min($Width - 1, [int]$p1.X))
      $sy = [Math]::Max(0, [Math]::Min($Height - 1, [int]$p1.Y))
      $fg = $fgMask[$sy * $Width + $sx]
      if ($fg -lt 0.2) { continue }

      $fadeY = [Math]::Min(1.0, ($p1.Y - 420.0) / 140.0)
      if ($fadeY -le 0.0) { continue }

      $edgeFactor = [Math]::Abs($lum[$sy * $Width + [Math]::Min($Width - 1, $sx + 3)] - $lum[$sy * $Width + [Math]::Max(0, $sx - 3)])
      $alpha = [int][Math]::Min(205, (28 + $edgeFactor * 2.2) * $fadeY * $fg)
      if ($alpha -lt 14) { continue }

      $contourGlowPen.Color = [System.Drawing.Color]::FromArgb([int]($alpha * 0.28), 70, 195, 255)
      $contourPen.Color = [System.Drawing.Color]::FromArgb($alpha, 195, 232, 255)
      $g.DrawLine($contourGlowPen, $p1, $p2)
      $g.DrawLine($contourPen, $p1, $p2)
    }
  }
  $contourPen.Dispose()
  $contourGlowPen.Dispose()

  # 2) Ultra-fine hexagonal 3D stipple point-cloud across face, hair, neck, hands, and mic
  $spacingX = 3.1
  $spacingY = 2.7
  $dotBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::White)
  $softBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::White)

  $rowIdx = 0
  for ($py = 24.0; $py -lt ($Height - 8); $py += $spacingY) {
    $xShift = if ($rowIdx % 2 -eq 1) { $spacingX * 0.5 } else { 0.0 }
    for ($px = 20.0 + $xShift; $px -lt ($Width - 20); $px += $spacingX) {
      $gx = [Math]::Max(2, [Math]::Min($Width - 3, [int]$px))
      $gy = [Math]::Max(2, [Math]::Min($Height - 3, [int]$py))
      $idx = $gy * $Width + $gx

      $fg = $fgMask[$idx]
      if ($fg -lt 0.12) { continue }

      $v = $lum[$idx]
      $dx = $lum[$gy * $Width + $gx + 2] - $lum[$gy * $Width + $gx - 2]
      $dy = $lum[($gy + 2) * $Width + $gx] - $lum[($gy - 2) * $Width + $gx]
      $edge = [Math]::Sqrt($dx * $dx + $dy * $dy)

      # Sculptural 3D chiaroscuro response: crisp highlights, deep shadows, hair rim + lapel edges
      $signal = [Math]::Max(0.0, ($v - 16.0)) * 1.05 + $edge * 1.45
      $norm = [Math]::Min(1.0, $signal / 190.0) * $fg

      # Fade stipple dots gracefully in lower blazer zone so contour waves take focus there
      if ($py -gt 430 -and $v -lt 70) {
        $norm *= [Math]::Max(0.15, 1.0 - (($py - 430) / 260.0))
      }

      if ($norm -lt 0.04) { continue }

      # Non-linear curve keeps dots separated like fine micro-beads without merging
      $shaped = [Math]::Pow($norm, 1.25)
      $radius = 0.28 + $shaped * 0.88
      $alpha = [int][Math]::Min(255, 22 + $shaped * 233)

      # Cool silver-ice-blue palette matching the reference hologram
      $cr = [int](105 + $shaped * 145)
      $cg = [int](165 + $shaped * 85)
      $cb = [int](225 + $shaped * 30)

      if ($shaped -gt 0.55) {
        $softBrush.Color = [System.Drawing.Color]::FromArgb([int]($alpha * 0.18), 140, 215, 255)
        $sr = $radius * 2.0
        $g.FillEllipse($softBrush, [float]($px - $sr), [float]($py - $sr), [float]($sr * 2), [float]($sr * 2))
      }

      $dotBrush.Color = [System.Drawing.Color]::FromArgb($alpha, $cr, $cg, $cb)
      $g.FillEllipse($dotBrush, [float]($px - $radius), [float]($py - $radius), [float]($radius * 2), [float]($radius * 2))
    }
    $rowIdx++
  }
  $dotBrush.Dispose()
  $softBrush.Dispose()

  # 3) Minimal crisp HUD accents matching reference (ruler tick marks, thin '+' crosshairs, faint left data)
  $tickPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(225, 235, 244, 255), 1.6)
  $tickDimPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(135, 165, 185, 210), 1.3)
  $rx = 76
  $ry = 112
  for ($i = 0; $i -le 10; $i++) {
    $tx = $rx + $i * 23
    if ($i % 5 -eq 0) {
      $g.DrawLine($tickPen, $tx, $ry, $tx, $ry + 14)
    } else {
      $g.DrawLine($tickDimPen, $tx, $ry + 1, $tx, $ry + 8)
    }
  }

  $crossPen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(185, 215, 230, 245), 1.6)
  foreach ($pt in @(@(66, 360), @(534, 360))) {
    $cx = $pt[0]; $cy = $pt[1]
    $g.DrawLine($crossPen, $cx - 8, $cy, $cx + 8, $cy)
    $g.DrawLine($crossPen, $cx, $cy - 8, $cx, $cy + 8)
  }

  $font = [System.Drawing.Font]::new("Consolas", 6.5)
  $txtBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(72, 165, 205, 235))
  $chars = "01AF7C9E2B4D80X9"
  for ($i = 0; $i -lt 36; $i++) {
    $ch = $chars[($i * 5 + 3) % $chars.Length].ToString()
    $g.DrawString($ch, $font, $txtBrush, 14, 36 + $i * 18)
    if ($i % 2 -eq 0) {
      $ch2 = $chars[($i * 7 + 1) % $chars.Length].ToString()
      $g.DrawString($ch2, $font, $txtBrush, 32, 48 + $i * 18)
    }
  }
  $font.Dispose()
  $txtBrush.Dispose()
  $tickPen.Dispose()
  $tickDimPen.Dispose()
  $crossPen.Dispose()

  $g.Dispose()
  $absOut = Join-Path (Get-Location) $OutPath
  $outBmp.Save($absOut, [System.Drawing.Imaging.ImageFormat]::Png)
  $outBmp.Dispose()
  Write-Output "Generated refined holographic PNG: $OutPath ($($Width)x$($Height))"
}
finally {
  $srcBmp.Dispose()
}
