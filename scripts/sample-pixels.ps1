param(
  [string]$ImagePath = "assets/avatar.jpg",
  [string]$OutPath = "assets/avatar-pixels.json",
  [int]$Cols = 30,
  [int]$Rows = 36,
  [int]$BoxWidth = 300,
  [int]$BoxHeight = 360
)

Add-Type -AssemblyName System.Drawing

$resolvedImg = (Resolve-Path $ImagePath).Path
$bmp = [System.Drawing.Bitmap]::new($resolvedImg)

try {
  $srcW = $bmp.Width
  $srcH = $bmp.Height

  # Match SVG preserveAspectRatio="xMidYMin slice" inside BoxWidth x BoxHeight
  $scale = [Math]::Max($BoxWidth / $srcW, $BoxHeight / $srcH)
  $visW = $BoxWidth / $scale
  $visH = $BoxHeight / $scale
  $offsetX = ($srcW - $visW) / 2.0
  $offsetY = 0.0

  $pixels = New-Object System.Collections.Generic.List[string]

  for ($r = 0; $r -lt $Rows; $r++) {
    for ($c = 0; $c -lt $Cols; $c++) {
      $cx = $offsetX + (($c + 0.5) / $Cols) * $visW
      $cy = $offsetY + (($r + 0.5) / $Rows) * $visH

      $rSum = 0; $gSum = 0; $bSum = 0; $cnt = 0
      for ($dy = -4; $dy -le 4; $dy += 4) {
        for ($dx = -4; $dx -le 4; $dx += 4) {
          $px = [Math]::Max(0, [Math]::Min($srcW - 1, [int][Math]::Round($cx + $dx)))
          $py = [Math]::Max(0, [Math]::Min($srcH - 1, [int][Math]::Round($cy + $dy)))
          $col = $bmp.GetPixel($px, $py)
          $rSum += $col.R
          $gSum += $col.G
          $bSum += $col.B
          $cnt++
        }
      }

      $rr = [int]($rSum / $cnt)
      $gg = [int]($gSum / $cnt)
      $bb = [int]($bSum / $cnt)
      $pixels.Add(("#{0:x2}{1:x2}{2:x2}" -f $rr, $gg, $bb))
    }
  }

  $payload = [ordered]@{
    cols = $Cols
    rows = $Rows
    boxWidth = $BoxWidth
    boxHeight = $BoxHeight
    colors = $pixels
  } | ConvertTo-Json -Compress

  [System.IO.File]::WriteAllText((Join-Path (Get-Location) $OutPath), $payload, [System.Text.Encoding]::UTF8)
  Write-Output "Sampled $($Cols)x$($Rows) ($($pixels.Count)) pixels to $OutPath"
}
finally {
  $bmp.Dispose()
}
