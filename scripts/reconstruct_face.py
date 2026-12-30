"""
Volumetric 3D Facial Point-Cloud Reconstruction Pipeline for JRAM Holographic Identity Engine.

Uses assets/avatar.jpg ONLY during preprocessing to compute:
  1. Subject silhouette & facial feature importance mask (no raw RGB texture output).
  2. Anatomically proportioned 3D depth field (seamless cranial ellipsoid, realistic nasal
     ridge/tip, orbital sockets, malar cheekbones, sculpted lips, jawline, ear, curly hair
     crown, neck cylinder, blazer bust, and complete 360° posterior shell).
  3. True 3D surface normals (nx, ny, nz) for view-dependent GLSL holographic lighting.

Outputs:
  - docs/data/face-cloud.js (compact ES module)
  - Optional 4-angle diagnostic PNG when --preview-out is supplied.
"""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter


ROOT = Path(__file__).resolve().parent.parent
DEFAULT_IMG = ROOT / "assets" / "avatar.jpg"
DEFAULT_OUT = ROOT / "docs" / "data" / "face-cloud.js"


LANDMARKS = {
    "head_center": (0.440, 0.235),
    "hair_top": (0.470, 0.080),
    "hair_left": (0.280, 0.170),
    "hair_right": (0.620, 0.180),
    "forehead": (0.400, 0.175),
    "left_brow": (0.345, 0.215),
    "right_brow": (0.430, 0.210),
    "left_eye": (0.348, 0.237),
    "right_eye": (0.432, 0.233),
    "nose_bridge": (0.382, 0.235),
    "nose_tip": (0.365, 0.275),
    "nose_base": (0.390, 0.286),
    "cheek_left": (0.340, 0.275),
    "cheek_right": (0.455, 0.272),
    "mouth_left": (0.362, 0.313),
    "mouth_center": (0.392, 0.312),
    "mouth_right": (0.428, 0.308),
    "chin": (0.398, 0.362),
    "jaw_mid": (0.505, 0.325),
    "ear_center": (0.558, 0.268),
    "neck_base": (0.460, 0.415),
    "shoulder_l": (0.175, 0.485),
    "shoulder_r": (0.790, 0.465),
}


def gaussian_2d(uu: np.ndarray, vv: np.ndarray, cu: float, cv: float, su: float, sv: float) -> np.ndarray:
    return np.exp(-0.5 * (((uu - cu) / su) ** 2 + ((vv - cv) / sv) ** 2))


def segment_ridge(
    uu: np.ndarray,
    vv: np.ndarray,
    p0: tuple[float, float],
    p1: tuple[float, float],
    radius_perp: float,
    radius_along: float = 0.0,
) -> np.ndarray:
    dx = p1[0] - p0[0]
    dy = p1[1] - p0[1]
    seg_len2 = dx * dx + dy * dy + 1e-8
    t = ((uu - p0[0]) * dx + (vv - p0[1]) * dy) / seg_len2
    t_clamped = np.clip(t, 0.0, 1.0)
    px = p0[0] + t_clamped * dx
    py = p0[1] + t_clamped * dy
    dist2 = (uu - px) ** 2 + (vv - py) ** 2
    ridge = np.exp(-0.5 * dist2 / (radius_perp ** 2))
    if radius_along > 0:
        over = np.maximum(0.0, np.abs(t - 0.5) - 0.5)
        ridge *= np.exp(-0.5 * (over * math.sqrt(seg_len2) / radius_along) ** 2)
    return ridge


def build_depth_and_maps(img_path: Path, work_w: int = 360, work_h: int = 480):
    src = Image.open(img_path).convert("RGB").resize((work_w, work_h), Image.Resampling.LANCZOS)
    arr = np.asarray(src, dtype=np.float32)

    r_ch, g_ch, b_ch = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]
    lum = 0.299 * r_ch + 0.587 * g_ch + 0.114 * b_ch

    blur_img = Image.fromarray(lum.astype(np.uint8)).filter(ImageFilter.GaussianBlur(radius=5.0))
    lum_smooth = np.asarray(blur_img, dtype=np.float32)
    high_pass = np.clip((lum - lum_smooth) / 36.0, -1.0, 1.0)

    gx = np.zeros_like(lum)
    gy = np.zeros_like(lum)
    gx[:, 1:-1] = lum[:, 2:] - lum[:, :-2]
    gy[1:-1, :] = lum[2:, :] - lum[:-2, :]
    grad = np.sqrt(gx * gx + gy * gy)
    grad_norm = np.clip(grad / 65.0, 0.0, 1.0)

    # Separate subject cleanly from blue-navy studio backdrop
    blue_excess = b_ch - r_ch
    is_bg = (r_ch < 28.0) & (g_ch < 40.0) & (blue_excess > 9.0)
    fg = np.where(is_bg, 0.0, np.clip((18.0 - blue_excess) / 14.0 + r_ch / 44.0, 0.0, 1.0))
    fg = (
        np.asarray(
            Image.fromarray((fg * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(radius=1.6)),
            dtype=np.float32,
        )
        / 255.0
    )

    u_lin = np.linspace(0.0, 1.0, work_w, dtype=np.float32)
    v_lin = np.linspace(0.0, 1.0, work_h, dtype=np.float32)
    uu, vv = np.meshgrid(u_lin, v_lin)

    # Clean holographic bust boundary (head + neck + upper blazer/shoulders)
    bust_fade = np.clip((0.55 - vv) / 0.075, 0.0, 1.0)
    fg *= bust_fade

    # ------------------------------------------------------------------
    # Anatomical 3D Depth Field (Realistic Human Facial Proportions)
    # ------------------------------------------------------------------
    hc_u, hc_v = LANDMARKS["head_center"]
    du = (uu - hc_u) * 0.75  # aspect-corrected horizontal distance
    dv = vv - hc_v

    # 1. Cranial ellipsoid (matches real head silhouette cleanly so front & back meet seamlessly)
    head_rx, head_ry = 0.165, 0.165
    r2_head = (du / head_rx) ** 2 + (dv / head_ry) ** 2
    z_cranium = np.sqrt(np.maximum(0.0, 1.0 - np.minimum(1.0, r2_head))) * 0.56

    # 2. Curly hair crown volume (realistic 3D curls without flat edges)
    hair_region = (
        gaussian_2d(uu, vv, 0.46, 0.135, 0.145, 0.068)
        + 0.7 * gaussian_2d(uu, vv, 0.33, 0.175, 0.075, 0.065)
        + 0.75 * gaussian_2d(uu, vv, 0.575, 0.185, 0.075, 0.075)
    )
    hair_region = np.clip(hair_region, 0.0, 1.0)
    is_dark_hair = (lum < 58.0) & (vv < 0.33) & (fg > 0.25)
    z_hair = hair_region * 0.44 + np.where(is_dark_hair, 0.045 * grad_norm + 0.025 * high_pass, 0.0)

    # 3. Anatomically Scaled Facial Landmarks (smooth realistic nose & features)
    nose_ridge = segment_ridge(uu, vv, LANDMARKS["nose_bridge"], LANDMARKS["nose_tip"], 0.029, 0.022)
    nose_tip = gaussian_2d(uu, vv, *LANDMARKS["nose_tip"], 0.028, 0.023)
    nose_wings = gaussian_2d(uu, vv, *LANDMARKS["nose_base"], 0.040, 0.018)

    brow_l = segment_ridge(uu, vv, (0.315, 0.218), (0.372, 0.211), 0.014, 0.01)
    brow_r = segment_ridge(uu, vv, (0.402, 0.210), (0.462, 0.207), 0.014, 0.01)

    socket_l = gaussian_2d(uu, vv, *LANDMARKS["left_eye"], 0.026, 0.017)
    socket_r = gaussian_2d(uu, vv, *LANDMARKS["right_eye"], 0.028, 0.017)
    eyeball_l = gaussian_2d(uu, vv, *LANDMARKS["left_eye"], 0.012, 0.008)
    eyeball_r = gaussian_2d(uu, vv, *LANDMARKS["right_eye"], 0.012, 0.008)

    cheek_l = gaussian_2d(uu, vv, *LANDMARKS["cheek_left"], 0.036, 0.034)
    cheek_r = gaussian_2d(uu, vv, *LANDMARKS["cheek_right"], 0.044, 0.036)

    lips = segment_ridge(uu, vv, LANDMARKS["mouth_left"], LANDMARKS["mouth_right"], 0.015, 0.010)
    lip_crease = segment_ridge(uu, vv, LANDMARKS["mouth_left"], LANDMARKS["mouth_right"], 0.004, 0.005)
    chin = gaussian_2d(uu, vv, *LANDMARKS["chin"], 0.036, 0.028)
    jaw = segment_ridge(uu, vv, LANDMARKS["chin"], LANDMARKS["jaw_mid"], 0.024, 0.02)

    ear_helix = gaussian_2d(uu, vv, *LANDMARKS["ear_center"], 0.022, 0.030)
    ear_concha = gaussian_2d(uu, vv, 0.556, 0.268, 0.010, 0.014)

    z_landmarks = (
        0.068 * nose_ridge
        + 0.045 * nose_tip
        + 0.025 * nose_wings
        + 0.032 * (brow_l + brow_r)
        - 0.045 * (socket_l + socket_r)
        + 0.022 * (eyeball_l + eyeball_r)
        + 0.036 * (cheek_l + cheek_r)
        + 0.038 * lips
        - 0.018 * lip_crease
        + 0.042 * chin
        + 0.022 * jaw
        + 0.030 * ear_helix
        - 0.022 * ear_concha
    )

    # 4. Neck cylinder & Blazer bust curvature
    neck_region = gaussian_2d(uu, vv, 0.458, 0.40, 0.070, 0.074)
    neck_cyl = np.sqrt(np.maximum(0.0, 1.0 - np.minimum(1.0, ((uu - 0.458) / 0.085) ** 2))) * 0.34
    z_neck = neck_region * neck_cyl

    torso_mask = np.clip((vv - 0.36) / 0.10, 0.0, 1.0)
    torso_dx = (uu - 0.48) / 0.36
    z_torso = torso_mask * (np.sqrt(np.maximum(0.0, 1.0 - np.minimum(1.0, torso_dx ** 2))) * 0.44)
    lapel_l = segment_ridge(uu, vv, (0.37, 0.40), (0.45, 0.54), 0.025, 0.02)
    lapel_r = segment_ridge(uu, vv, (0.56, 0.39), (0.49, 0.54), 0.025, 0.02)
    z_torso += torso_mask * 0.06 * (lapel_l + lapel_r)

    face_blend = np.clip(1.0 - np.clip((vv - 0.35) / 0.09, 0.0, 1.0), 0.0, 1.0)
    z_surface = (
        face_blend * np.maximum(z_cranium, z_hair)
        + z_landmarks
        + (1.0 - face_blend) * np.maximum(z_neck, z_torso)
        + 0.022 * high_pass * fg
        + 0.015 * grad_norm * fg
    )

    # Smooth depth map slightly so surface normals are sculptural, not spiky
    z_smooth = (
        np.asarray(
            Image.fromarray(np.clip(z_surface * 255.0, 0, 255).astype(np.uint8)).filter(
                ImageFilter.GaussianBlur(radius=2.2)
            ),
            dtype=np.float32,
        )
        / 255.0
    )

    # 3D surface normals
    dz_dx = np.zeros_like(z_smooth)
    dz_dy = np.zeros_like(z_smooth)
    dz_dx[:, 1:-1] = (z_smooth[:, 2:] - z_smooth[:, :-2]) * 24.0
    dz_dy[1:-1, :] = (z_smooth[2:, :] - z_smooth[:-2, :]) * 24.0
    nx, ny, nz = -dz_dx, dz_dy, np.ones_like(z_smooth)
    n_len = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-8
    nx, ny, nz = nx / n_len, ny / n_len, nz / n_len

    # 3D holographic illumination (N·L) multiplied by anatomical facial contrast (no washed-out eyes/brows!)
    l_key = np.array([-0.38, 0.45, 0.81], dtype=np.float32)
    l_key /= np.linalg.norm(l_key)
    l_rim = np.array([0.65, 0.18, 0.32], dtype=np.float32)
    l_rim /= np.linalg.norm(l_rim)

    ndotl = np.clip(nx * l_key[0] + ny * l_key[1] + nz * l_key[2], 0.0, 1.0)
    rim = np.clip(nx * l_rim[0] + ny * l_rim[1] + nz * l_rim[2], 0.0, 1.0) ** 1.5
    tonal_relief = np.clip((lum - 16.0) / 185.0, 0.0, 1.0)
    is_face_zone = vv < 0.39

    # Face keeps high-contrast eyes/brows/lips/hair via multiplicative tonal shaping;
    # blazer & curls keep crisp normal rim highlights.
    shade_3d = 0.38 + 0.62 * ndotl + 0.25 * rim
    face_lum = shade_3d * (0.06 + 0.94 * (tonal_relief ** 1.25)) + 0.18 * grad_norm * np.where(is_dark_hair, 1.0, 0.45)
    bust_lum = 0.14 + 0.34 * ndotl + 0.26 * rim + 0.32 * tonal_relief + 0.22 * grad_norm
    holo_brightness = np.clip(np.where(is_face_zone, face_lum, bust_lum), 0.04, 1.0)

    facial_features = (
        2.6 * (socket_l + socket_r)
        + 2.2 * (brow_l + brow_r)
        + 2.2 * (nose_ridge + nose_tip + nose_wings)
        + 2.4 * lips
        + 1.6 * (chin + jaw)
        + 1.4 * ear_helix
        + 1.1 * hair_region
    )
    face_focus = np.clip(1.0 - np.clip((vv - 0.37) / 0.12, 0.0, 1.0), 0.14, 1.0)
    # Sample predominantly on bright lit skin/features & crisp hair edges so dark eyes/brows stay dark!
    salience = fg * face_focus * (
        0.08 + 1.55 * (tonal_relief ** 1.15) + 0.75 * grad_norm + 0.55 * np.clip(facial_features, 0.0, 1.8) * tonal_relief
    )
    salience = np.where(is_dark_hair, np.maximum(salience, 0.12 + 0.95 * grad_norm), salience)
    salience = np.where((fg > 0.25) & (vv > 0.37), np.maximum(salience, 0.15 * fg), salience)

    return {
        "uu": uu,
        "vv": vv,
        "fg": fg,
        "z": z_surface,
        "nx": nx,
        "ny": ny,
        "nz": nz,
        "lum": holo_brightness,
        "salience": salience,
        "grad": grad_norm,
        "hair_mask": hair_region,
        "landmarks_strength": np.clip(
            nose_ridge + socket_l + socket_r + lips + brow_l + brow_r + ear_helix, 0.0, 1.5
        ),
    }


def sample_volumetric_cloud(maps: dict, num_front: int = 18500, num_back: int = 3800, seed: int = 2026):
    rng = np.random.default_rng(seed)
    h, w = maps["salience"].shape

    sal = maps["salience"].ravel()
    probs = sal / float(sal.sum())

    indices = rng.choice(sal.size, size=num_front, replace=True, p=probs)
    iy = indices // w
    ix = indices % w

    ju = (ix + rng.uniform(-0.48, 0.48, size=num_front)) / float(w)
    jv = (iy + rng.uniform(-0.48, 0.48, size=num_front)) / float(h)

    z_front = maps["z"][iy, ix] + rng.normal(0.0, 0.006, size=num_front)
    nxf = maps["nx"][iy, ix]
    nyf = maps["ny"][iy, ix]
    nzf = maps["nz"][iy, ix]
    lum_front = maps["lum"][iy, ix]
    grad_front = maps["grad"][iy, ix]
    lm_front = maps["landmarks_strength"][iy, ix]
    hair_front = maps["hair_mask"][iy, ix]

    hc_u, hc_v = LANDMARKS["head_center"]
    aspect = 0.75
    scale = 4.4

    xf = (ju - hc_u) * aspect * scale
    yf = -(jv - hc_v) * scale
    zf = z_front * 1.35

    # Seamless 360-degree posterior cranial & torso shell
    # Built directly around head_center so front & back ellipsoids meet with zero gap at +/-90°!
    n_back_head = int(num_back * 0.72)
    n_back_torso = num_back - n_back_head

    # Posterior cranial hemisphere overlapping smoothly around temples/ears (zero +/-90° gap)
    theta_h = rng.uniform(math.pi * 0.72, math.pi * 2.28, size=n_back_head)
    phi_h = np.arccos(rng.uniform(-0.55, 0.96, size=n_back_head))
    rx_h, ry_h, rz_h = 0.56, 0.72, 0.68
    xb_h = rx_h * np.sin(phi_h) * np.cos(theta_h)
    yb_h = ry_h * np.cos(phi_h) + 0.03
    zb_h = rz_h * np.sin(phi_h) * np.sin(theta_h) + 0.14
    # Add 3D curl relief on posterior cranium
    curl_disp = 0.042 * np.sin(xb_h * 16.0 + yb_h * 14.0) * np.cos(yb_h * 19.0)
    xb_h += curl_disp * np.cos(theta_h)
    zb_h += curl_disp * np.sin(theta_h)
    nxb_h = xb_h / rx_h
    nyb_h = (yb_h - 0.03) / ry_h
    nzb_h = (zb_h - 0.14) / rz_h

    # Posterior neck & upper blazer back
    yb_t = rng.uniform(-1.35, -0.52, size=n_back_torso)
    t_norm = (-yb_t - 0.52) / 0.83
    ang_t = rng.uniform(math.pi * 1.02, math.pi * 1.98, size=n_back_torso)
    rad_x_t = 0.34 + 0.92 * np.clip(t_norm * 1.4, 0.0, 1.0)
    rad_z_t = 0.32 + 0.24 * t_norm
    xb_t = rad_x_t * np.cos(ang_t) + 0.06
    zb_t = rad_z_t * np.sin(ang_t)
    nxb_t = np.cos(ang_t)
    nyb_t = np.zeros(n_back_torso, dtype=np.float32)
    nzb_t = np.sin(ang_t)

    xb = np.concatenate([xb_h, xb_t])
    yb = np.concatenate([yb_h, yb_t])
    zb = np.concatenate([zb_h, zb_t])
    nxb = np.concatenate([nxb_h, nxb_t])
    nyb = np.concatenate([nyb_h, nyb_t])
    nzb = np.concatenate([nzb_h, nzb_t])
    # Normalize back normals
    nb_len = np.sqrt(nxb * nxb + nyb * nyb + nzb * nzb) + 1e-8
    nxb, nyb, nzb = nxb / nb_len, nyb / nb_len, nzb / nb_len

    lum_back = np.concatenate([rng.uniform(0.28, 0.62, size=n_back_head), rng.uniform(0.18, 0.38, size=n_back_torso)])

    # Concatenate front & back shells
    xs = np.concatenate([xf, xb])
    ys = np.concatenate([yf, yb])
    zs = np.concatenate([zf, zb])
    nxs = np.concatenate([nxf, nxb])
    nys = np.concatenate([nyf, nyb])
    nzs = np.concatenate([nzf, nzb])
    lums = np.concatenate([lum_front, lum_back])
    lms = np.concatenate([lm_front, np.zeros(num_back, dtype=np.float32)])

    # Apply corrective +14 deg Y-rotation so front view frames face forward cleanly
    rot_y = math.radians(14.0)
    cos_r, sin_r = math.cos(rot_y), math.sin(rot_y)
    xr = xs * cos_r + zs * sin_r
    zr = -xs * sin_r + zs * cos_r
    yr = ys
    nxr = nxs * cos_r + nzs * sin_r
    nzr = -nxs * sin_r + nzs * cos_r
    nyr = nys

    # Re-center bounding centroid in X and Z around head axis
    head_pts = yr > -0.60
    cx_mean = float(xr[head_pts].mean())
    cz_mean = float(zr[head_pts].mean())
    xr -= cx_mean
    zr -= cz_mean

    sizes_front = np.clip(
        0.78 + 0.52 * (1.0 - np.clip(lm_front, 0.0, 1.0)) + 0.38 * grad_front + 0.18 * hair_front,
        0.68,
        1.70,
    )
    sizes_back = rng.uniform(0.85, 1.35, size=num_back)
    sizes = np.concatenate([sizes_front, sizes_back])

    color_mix = np.clip(0.14 + 0.58 * (1.0 - lums) + rng.uniform(-0.07, 0.07, size=xs.size), 0.0, 0.75)
    gold_mask = (lms > 0.72) & (rng.random(xs.size) < 0.055)
    color_mix = np.where(gold_mask, rng.uniform(0.88, 1.0, size=xs.size), color_mix)

    perm = rng.permutation(xs.size)
    return {
        "count": int(xs.size),
        "x": np.round(xr[perm], 4).tolist(),
        "y": np.round(yr[perm], 4).tolist(),
        "z": np.round(zr[perm], 4).tolist(),
        "nx": np.round(nxr[perm], 3).tolist(),
        "ny": np.round(nyr[perm], 3).tolist(),
        "nz": np.round(nzr[perm], 3).tolist(),
        "l": np.round(np.clip(lums[perm], 0.08, 1.0), 3).tolist(),
        "s": np.round(sizes[perm], 2).tolist(),
        "c": np.round(color_mix[perm], 3).tolist(),
    }


def render_multiview_diagnostic(cloud: dict, out_png: Path) -> None:
    angles = [("0° FRONT", 0), ("+42° 3/4", 42), ("+85° PROFILE", 85), ("180° BACK", 180)]
    pw, ph = 320, 420
    sheet = Image.new("RGB", (pw * len(angles), ph), (8, 11, 18))
    draw = ImageDraw.Draw(sheet)

    x = np.array(cloud["x"], dtype=np.float32)
    y = np.array(cloud["y"], dtype=np.float32)
    z = np.array(cloud["z"], dtype=np.float32)
    nx = np.array(cloud["nx"], dtype=np.float32)
    nz = np.array(cloud["nz"], dtype=np.float32)
    lum = np.array(cloud["l"], dtype=np.float32)
    col = np.array(cloud["c"], dtype=np.float32)

    for idx, (label, deg) in enumerate(angles):
        rad = math.radians(deg)
        ca, sa = math.cos(rad), math.sin(rad)
        rx = x * ca + z * sa
        rz = -x * sa + z * ca
        rnz = -nx * sa + nz * ca

        dist = 3.8
        proj = dist / (dist - rz)
        sx = (rx * proj * 125.0 + pw * 0.5 + idx * pw).astype(np.int32)
        sy = (-y * proj * 125.0 + ph * 0.42).astype(np.int32)

        order = np.argsort(rz)
        px_arr = sheet.load()
        for k in order:
            px, py = int(sx[k]), int(sy[k])
            if idx * pw <= px < (idx + 1) * pw and 0 <= py < ph:
                # Simulate the GLSL view-facing attenuation (front dims nicely when viewing back)
                facing = float(np.clip((rnz[k] + 0.35) / 0.85, 0.14, 1.0))
                depth_fade = float(np.clip((rz[k] + 0.9) / 1.8, 0.35, 1.0))
                b_val = float(lum[k]) * depth_fade * facing
                if col[k] > 0.85:
                    rgb = (int(255 * b_val), int(181 * b_val), int(71 * b_val))
                else:
                    t = float(col[k]) / 0.75
                    rgb = (
                        int(b_val * 10),
                        int(b_val * (217 * (1 - t) + 123 * t)),
                        int(b_val * 255),
                    )
                cur = px_arr[px, py]
                px_arr[px, py] = (min(255, cur[0] + rgb[0]), min(255, cur[1] + rgb[1]), min(255, cur[2] + rgb[2]))

        draw.text((idx * pw + 14, 14), label, fill=(0, 217, 255))

    out_png.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_png)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--image", type=Path, default=DEFAULT_IMG)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    parser.add_argument("--preview-out", type=Path, default=None)
    parser.add_argument("--front", type=int, default=18500)
    parser.add_argument("--back", type=int, default=3800)
    args = parser.parse_args()

    maps = build_depth_and_maps(args.image)
    cloud = sample_volumetric_cloud(maps, num_front=args.front, num_back=args.back)

    args.out.parent.mkdir(parents=True, exist_ok=True)
    js_payload = (
        "// Auto-generated 3D volumetric facial point cloud (no raw RGB photo texture).\n"
        f"export const FACE_CLOUD = {json.dumps(cloud, separators=(',', ':'))};\n"
    )
    args.out.write_text(js_payload, encoding="utf-8")
    print(f"Saved {cloud['count']} 3D particles -> {args.out} ({args.out.stat().st_size} bytes)")

    if args.preview_out is not None:
        render_multiview_diagnostic(cloud, args.preview_out)
        print(f"Saved multi-view 3D diagnostic -> {args.preview_out}")


if __name__ == "__main__":
    main()
