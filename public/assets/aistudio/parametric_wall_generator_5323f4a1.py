#!/usr/bin/env python3
"""
Parametric Wave Wall Generator (3D STL + CNC DXF Profiles + Sheet Nesting)
--------------------------------------------------------------------------
Generates custom-dimensioned parametric slat walls with:
  1. Full 3D binary STL assembly (including optional wall-mounted French cleat rails)
  2. Sequential 2D DXF cutting profiles with dual-side engraved slat IDs
  3. Interlocking sheet nesting layout DXF + individual sheet DXFs (with auto-splitting
     if wall height exceeds usable sheet length)
  4. Fabrication & assembly specification summary (.txt)

Requirements:
  - Python 3.8+
  - numpy (`pip install numpy`)
"""

import argparse
import os
import struct
import zipfile
import numpy as np


def wave_profile(x_norm: np.ndarray, y_norm: np.ndarray, seed_phase: float = 0.0) -> np.ndarray:
    """Computes smooth, organic diagonal wave ridges across normalized [0, 1] wall coordinates."""
    u = x_norm * 1.15 - y_norm * 0.55 + seed_phase
    v = x_norm * 0.45 + y_norm * 0.95
    w1 = np.sin(2.0 * np.pi * (1.6 * u + 0.25 * np.sin(2.0 * np.pi * v)))
    w2 = 0.55 * np.sin(2.0 * np.pi * (2.8 * u - 1.1 * v + 0.35))
    w3 = 0.35 * np.cos(2.0 * np.pi * (0.9 * x_norm + 1.7 * y_norm + 0.2 * np.sin(np.pi * x_norm)))
    return w1 + w2 + w3


def get_back_edge_points(seg_len: float, cleat_ys: list, cleat_depth: float, cleat_flat: float, cleat_bevel: float):
    """Returns ordered (y_local, z_back) vertices along a slat segment's back edge."""
    pts = [(0.0, 0.0)]
    for yb in cleat_ys:
        top_y = yb + cleat_flat + cleat_bevel
        if yb > 10.0 and top_y < seg_len - 10.0:
            pts.append((yb, 0.0))
            pts.append((yb, cleat_depth))
            pts.append((yb + cleat_flat, cleat_depth))
            pts.append((top_y, 0.0))
    pts.append((seg_len, 0.0))
    return pts


def write_dxf_header_and_layers(f):
    f.write("0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n4\n0\nENDSEC\n")
    f.write("0\nSECTION\n2\nTABLES\n0\nTABLE\n2\nLAYER\n70\n5\n")
    layers = [
        ("SHEET_BOUNDARY", 8),      # Gray: Sheet stock border
        ("CUT_OUTLINE", 7),         # White/Black: Closed outer CNC cut polyline
        ("ENGRAVE_FRONT_SIDE", 3),  # Green: Front/top-face engraved slat ID
        ("ENGRAVE_BACK_SIDE", 5),   # Blue: Back/flip-face engraved slat ID
        ("ANNOTATION", 2)           # Yellow: Sheet numbers & notes
    ]
    for name, color in layers:
        f.write(f"0\nLAYER\n2\n{name}\n70\n0\n62\n{color}\n6\nCONTINUOUS\n")
    f.write("0\nENDTAB\n0\nENDSEC\n")
    f.write("0\nSECTION\n2\nENTITIES\n")


def draw_segment_horizontal(f, ox: float, oy: float, seg: dict, flip_wavy_up: bool = True):
    """Draws one slat segment horizontally (length along +X, depth along +Y) in R12 DXF."""
    y_local = seg["y_local"]
    z_prof = seg["z"]
    back_pts = seg["back_pts"]
    max_z = seg["max_z"]
    label_code = seg["code"]
    engrave_ys = seg["engrave_ys"]

    f.write("0\nPOLYLINE\n8\nCUT_OUTLINE\n66\n1\n70\n1\n")
    if flip_wavy_up:
        for by, bz in back_pts:
            f.write(f"0\nVERTEX\n8\nCUT_OUTLINE\n10\n{ox + by:.3f}\n20\n{oy + bz:.3f}\n")
        for idx in range(len(y_local) - 1, -1, -1):
            px = ox + y_local[idx]
            py = oy + z_prof[idx]
            f.write(f"0\nVERTEX\n8\nCUT_OUTLINE\n10\n{px:.3f}\n20\n{py:.3f}\n")
    else:
        back_y = oy + max_z
        for by, bz in back_pts:
            f.write(f"0\nVERTEX\n8\nCUT_OUTLINE\n10\n{ox + by:.3f}\n20\n{back_y - bz:.3f}\n")
        for idx in range(len(y_local) - 1, -1, -1):
            px = ox + y_local[idx]
            py = back_y - z_prof[idx]
            f.write(f"0\nVERTEX\n8\nCUT_OUTLINE\n10\n{px:.3f}\n20\n{py:.3f}\n")
    f.write("0\nSEQEND\n")

    for ey in engrave_ys:
        tx = ox + ey - 18.0
        ty = (oy + 24.0) if flip_wavy_up else (oy + max_z - 32.0)
        f.write(f"0\nTEXT\n8\nENGRAVE_FRONT_SIDE\n10\n{tx:.3f}\n20\n{ty:.3f}\n40\n9.0\n1\n{label_code}\n")
        f.write(f"0\nTEXT\n8\nENGRAVE_BACK_SIDE\n10\n{tx:.3f}\n20\n{ty:.3f}\n40\n9.0\n1\n{label_code}\n")


def pack_segments_into_sheets(segments: list, sheet_l: float, sheet_w: float, margin: float, part_gap: float):
    """Packs slat segments into sheets using alternating wave-to-wave interlocking nesting."""
    sheets = []
    remaining = list(segments)
    usable_y0 = margin
    usable_y1 = sheet_w - margin

    while remaining:
        sheet_items = []
        prev_top_profile = None
        prev_up = True

        idx = 0
        while idx < len(remaining):
            seg = remaining[idx]
            z = seg["z"]
            max_z = seg["max_z"]
            seg_len = float(seg["y_local"][-1])
            usable_x0 = max(margin, (sheet_l - seg_len) / 2.0)

            if prev_top_profile is None:
                oy = usable_y0
                top_prof = oy + z
                if np.max(top_prof) <= usable_y1:
                    sheet_items.append((seg, usable_x0, oy, True))
                    prev_top_profile = top_prof
                    prev_up = True
                    remaining.pop(idx)
                    continue
                idx += 1
            else:
                if prev_up:
                    req_back_y = float(np.max(prev_top_profile + z)) + part_gap
                    oy = req_back_y - max_z
                    if req_back_y <= usable_y1:
                        sheet_items.append((seg, usable_x0, oy, False))
                        prev_top_profile = np.full_like(z, req_back_y)
                        prev_up = False
                        remaining.pop(idx)
                        continue
                    idx += 1
                else:
                    oy = float(np.max(prev_top_profile)) + part_gap
                    top_prof = oy + z
                    if np.max(top_prof) <= usable_y1:
                        sheet_items.append((seg, usable_x0, oy, True))
                        prev_top_profile = top_prof
                        prev_up = True
                        remaining.pop(idx)
                        continue
                    idx += 1
        sheets.append(sheet_items)
    return sheets


def build_stl(
    stl_path: str,
    n_slats: int,
    x_offset: float,
    pitch: float,
    slat_thick: float,
    wall_w: float,
    wall_h: float,
    y_vals: np.ndarray,
    z_grid: np.ndarray,
    use_cleats: bool,
    cleat_ys_full: list,
    cleat_depth: float,
    cleat_flat: float,
    cleat_bevel: float
):
    """Exports a watertight binary STL of the complete parametric wall and French cleat rails."""
    triangles = []

    def add_quad(p0, p1, p2, p3):
        triangles.append((p0, p1, p2))
        triangles.append((p0, p2, p3))

    back_pts_full = (
        get_back_edge_points(wall_h, cleat_ys_full, cleat_depth, cleat_flat, cleat_bevel)
        if use_cleats else [(0.0, 0.0), (wall_h, 0.0)]
    )
    all_ys = np.array(sorted(set(list(np.round(y_vals, 4)) + [p[0] for p in back_pts_full])))

    def eval_back_z(y):
        if not use_cleats:
            return 0.0
        for yb in cleat_ys_full:
            if yb < y < yb + cleat_flat:
                return cleat_depth
            elif yb + cleat_flat <= y < yb + cleat_flat + cleat_bevel:
                t = (y - (yb + cleat_flat)) / cleat_bevel
                return cleat_depth * (1.0 - t)
        return 0.0

    for i in range(n_slats):
        x0 = x_offset + i * pitch
        x1 = x0 + slat_thick
        z_front_all = np.interp(all_ys, y_vals, z_grid[i])

        add_quad((x0, 0.0, 0.0), (x1, 0.0, 0.0), (x1, 0.0, z_front_all[0]), (x0, 0.0, z_front_all[0]))
        add_quad((x0, wall_h, 0.0), (x0, wall_h, z_front_all[-1]), (x1, wall_h, z_front_all[-1]), (x1, wall_h, 0.0))

        for j in range(len(all_ys) - 1):
            ya, yb = all_ys[j], all_ys[j + 1]
            if abs(yb - ya) < 1e-6:
                continue
            zba = eval_back_z(ya + 1e-4)
            zbb = eval_back_z(yb - 1e-4)
            zfa = z_front_all[j]
            zfb = z_front_all[j + 1]

            add_quad((x0, ya, zba), (x0, yb, zbb), (x1, yb, zbb), (x1, ya, zba))
            add_quad((x0, ya, zfa), (x1, ya, zfa), (x1, yb, zfb), (x0, yb, zfb))
            add_quad((x0, ya, zba), (x0, ya, zfa), (x0, yb, zfb), (x0, yb, zbb))
            add_quad((x1, ya, zba), (x1, yb, zbb), (x1, yb, zfb), (x1, ya, zfa))

        if use_cleats:
            for yb in cleat_ys_full:
                add_quad((x0, yb, 0.0), (x0, yb, cleat_depth), (x1, yb, cleat_depth), (x1, yb, 0.0))

    if use_cleats:
        for yb in cleat_ys_full:
            yc0 = yb + 5.0
            yc1 = yb + cleat_flat
            yc2 = yb + cleat_flat + cleat_bevel
            add_quad((0.0, yc0, 0.0), (0.0, yc2, 0.0), (wall_w, yc2, 0.0), (wall_w, yc0, 0.0))
            add_quad((0.0, yc0, 0.0), (wall_w, yc0, 0.0), (wall_w, yc0, cleat_depth), (0.0, yc0, cleat_depth))
            add_quad((0.0, yc0, cleat_depth), (wall_w, yc0, cleat_depth), (wall_w, yc1, cleat_depth), (0.0, yc1, cleat_depth))
            add_quad((0.0, yc1, cleat_depth), (wall_w, yc1, cleat_depth), (wall_w, yc2, 0.0), (0.0, yc2, 0.0))
            add_quad((0.0, yc0, 0.0), (0.0, yc0, cleat_depth), (0.0, yc1, cleat_depth), (0.0, yc2, 0.0))
            add_quad((wall_w, yc0, 0.0), (wall_w, yc2, 0.0), (wall_w, yc1, cleat_depth), (wall_w, yc0, cleat_depth))

    with open(stl_path, "wb") as f:
        header = f"Binary STL - Parametric Wave Wall {int(wall_w)}x{int(wall_h)}mm".encode("ascii")[:80].ljust(80, b"\0")
        f.write(header)
        f.write(struct.pack("<I", len(triangles)))
        for p0, p1, p2 in triangles:
            v1 = np.subtract(p1, p0)
            v2 = np.subtract(p2, p0)
            n = np.cross(v1, v2)
            norm = np.linalg.norm(n)
            if norm > 0:
                n = n / norm
            f.write(struct.pack("<3f3f3f3fH", n[0], n[1], n[2], p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2], 0))


def generate_parametric_wall(
    wall_w: float = 5000.0,
    wall_h: float = 2400.0,
    slat_thick: float = 18.0,
    slat_gap: float = 12.0,
    min_depth: float = 50.0,
    max_depth: float = 250.0,
    sheet_l: float = 2440.0,
    sheet_w: float = 1220.0,
    sheet_margin: float = 15.0,
    part_gap: float = 14.0,
    use_cleats: bool = True,
    cleat_depth: float = 18.0,
    seed_phase: float = 0.0,
    out_dir: str = "output_parametric_wall"
):
    os.makedirs(out_dir, exist_ok=True)
    temp_dir = os.path.join(out_dir, "_build_files")
    os.makedirs(temp_dir, exist_ok=True)

    pitch = slat_thick + slat_gap
    n_slats = int((wall_w + slat_gap) // pitch)
    actual_w = n_slats * slat_thick + (n_slats - 1) * slat_gap
    x_offset = (wall_w - actual_w) / 2.0

    # Determine if slats must be split vertically to fit sheet length
    usable_sheet_l = sheet_l - 2.0 * sheet_margin
    n_splits = max(1, int(np.ceil(wall_h / usable_sheet_l)))
    seg_h = wall_h / n_splits

    pts_per_seg = max(61, int(round(seg_h / 10.0)) + 1)
    y_seg_local = np.linspace(0.0, seg_h, pts_per_seg)

    # Full height grid
    y_full_list = [y_seg_local + s * seg_h for s in range(n_splits)]
    y_vals = np.concatenate([arr[:-1] for arr in y_full_list[:-1]] + [y_full_list[-1]])

    x_centers = x_offset + np.arange(n_slats) * pitch + slat_thick / 2.0
    X_grid, Y_grid = np.meshgrid(x_centers, y_vals, indexing="ij")
    raw_grid = wave_profile(X_grid / wall_w, Y_grid / wall_h, seed_phase=seed_phase)
    z_grid = min_depth + (raw_grid - raw_grid.min()) / (raw_grid.max() - raw_grid.min()) * (max_depth - min_depth)

    cleat_flat = 35.0
    cleat_bevel = cleat_depth

    # Place French cleats cleanly inside each segment
    if seg_h >= 1800.0:
        local_cleat_ys = [round(seg_h * 0.125, 1), round(seg_h * 0.5 - 25.0, 1), round(seg_h * 0.875 - 50.0, 1)]
        local_engrave_ys = [150.0, round(seg_h * 0.5, 1), round(seg_h - 150.0, 1)]
    else:
        local_cleat_ys = [round(seg_h * 0.2, 1), round(seg_h * 0.8 - 50.0, 1)]
        local_engrave_ys = [120.0, round(seg_h - 120.0, 1)]

    cleat_ys_full = [round(s * seg_h + cy, 1) for s in range(n_splits) for cy in local_cleat_ys]
    back_pts_seg = (
        get_back_edge_points(seg_h, local_cleat_ys, cleat_depth, cleat_flat, cleat_bevel)
        if use_cleats else [(0.0, 0.0), (seg_h, 0.0)]
    )

    # Collect segments
    segments = []
    step = pts_per_seg - 1
    for i in range(n_slats):
        slat_num = i + 1
        for s in range(n_splits):
            z_seg = z_grid[i, s * step : (s + 1) * step + 1]
            code = f"SLAT-{slat_num:03d}" if n_splits == 1 else f"SLAT-{slat_num:03d}-P{s+1}"
            segments.append({
                "slat": slat_num,
                "part": s + 1,
                "code": code,
                "y_local": y_seg_local,
                "z": z_seg,
                "max_z": float(np.max(z_seg)),
                "back_pts": back_pts_seg,
                "engrave_ys": local_engrave_ys
            })

    # 1. Build 3D STL
    stl_name = f"parametric_wave_wall_{int(wall_w)}x{int(wall_h)}mm.stl"
    stl_path = os.path.join(temp_dir, stl_name)
    build_stl(
        stl_path, n_slats, x_offset, pitch, slat_thick, wall_w, wall_h,
        y_vals, z_grid, use_cleats, cleat_ys_full, cleat_depth, cleat_flat, cleat_bevel
    )

    # 2. Build sequential profiles DXF
    prof_name = f"parametric_wave_profiles_{int(wall_w)}x{int(wall_h)}mm_{len(segments)}pcs.dxf"
    prof_path = os.path.join(temp_dir, prof_name)
    with open(prof_path, "w") as f:
        write_dxf_header_and_layers(f)
        for idx, seg in enumerate(segments):
            draw_segment_horizontal(f, 0.0, idx * (max_depth + 50.0), seg, flip_wavy_up=True)
        f.write("0\nENDSEC\n0\nEOF\n")

    # 3. Nest into sheets
    nested_sheets = pack_segments_into_sheets(segments, sheet_l, sheet_w, sheet_margin, part_gap)
    num_sheets = len(nested_sheets)

    master_nest_name = f"nesting_layout_{int(sheet_l)}x{int(sheet_w)}mm_{num_sheets}_sheets.dxf"
    master_nest_path = os.path.join(temp_dir, master_nest_name)
    with open(master_nest_path, "w") as f:
        write_dxf_header_and_layers(f)
        cols = 4
        for s_idx, items in enumerate(nested_sheets):
            sx = (s_idx % cols) * (sheet_l + 200.0)
            sy = (s_idx // cols) * (sheet_w + 250.0)
            f.write("0\nPOLYLINE\n8\nSHEET_BOUNDARY\n66\n1\n70\n1\n")
            for bx, by in [(sx, sy), (sx + sheet_l, sy), (sx + sheet_l, sy + sheet_w), (sx, sy + sheet_w)]:
                f.write(f"0\nVERTEX\n8\nSHEET_BOUNDARY\n10\n{bx:.3f}\n20\n{by:.3f}\n")
            f.write("0\nSEQEND\n")
            codes_str = ", ".join(it[0]["code"] for it in items)
            f.write(f"0\nTEXT\n8\nANNOTATION\n10\n{sx:.3f}\n20\n{sy + sheet_w + 25.0:.3f}\n40\n35.0\n1\nSHEET {s_idx+1:02d}/{num_sheets:02d} ({int(sheet_l)}x{int(sheet_w)}mm) | {codes_str}\n")
            for seg, ox, oy, flip_up in items:
                draw_segment_horizontal(f, sx + ox, sy + oy, seg, flip_wavy_up=flip_up)
        f.write("0\nENDSEC\n0\nEOF\n")

    indiv_files = []
    for s_idx, items in enumerate(nested_sheets):
        fname = f"sheet_{s_idx+1:02d}_of_{num_sheets:02d}_{int(sheet_l)}x{int(sheet_w)}mm.dxf"
        fpath = os.path.join(temp_dir, fname)
        with open(fpath, "w") as f:
            write_dxf_header_and_layers(f)
            f.write("0\nPOLYLINE\n8\nSHEET_BOUNDARY\n66\n1\n70\n1\n")
            for bx, by in [(0.0, 0.0), (sheet_l, 0.0), (sheet_l, sheet_w), (0.0, sheet_w)]:
                f.write(f"0\nVERTEX\n8\nSHEET_BOUNDARY\n10\n{bx:.3f}\n20\n{by:.3f}\n")
            f.write("0\nSEQEND\n")
            for seg, ox, oy, flip_up in items:
                draw_segment_horizontal(f, ox, oy, seg, flip_wavy_up=flip_up)
            f.write("0\nENDSEC\n0\nEOF\n")
        indiv_files.append((fpath, f"individual_sheets_dxf/{fname}"))

    # 4. Write specs summary
    readme_path = os.path.join(temp_dir, "README_Specs.txt")
    with open(readme_path, "w") as f:
        f.write(
            f"PARAMETRIC WAVE WALL ({int(wall_w)} x {int(wall_h)} mm) - FABRICATION SUMMARY\n"
            "===================================================================\n"
            f"Target Wall Footprint : {wall_w:.0f} mm (W) x {wall_h:.0f} mm (H)\n"
            f"Actual Slat Span      : {actual_w:.0f} mm ({n_slats} columns, {n_splits} piece(s) per column)\n"
            f"Slat Thickness / Gap  : {slat_thick:.0f} mm / {slat_gap:.0f} mm (Pitch: {pitch:.0f} mm)\n"
            f"Relief Depth Range    : {min_depth:.0f} mm min to {max_depth:.0f} mm max\n"
            f"Sheet Stock Size      : {sheet_l:.0f} mm x {sheet_w:.0f} mm ({num_sheets} sheets required)\n"
            f"French Cleat Pockets  : {'Enabled (' + str(int(cleat_depth)) + ' mm deep)' if use_cleats else 'Disabled'}\n"
        )

    # 5. Bundle into ZIP
    zip_name = f"parametric_wave_wall_{int(wall_w)}x{int(wall_h)}mm_package.zip"
    zip_path = os.path.join(out_dir, zip_name)
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.write(stl_path, arcname=stl_name)
        zf.write(prof_path, arcname=prof_name)
        zf.write(master_nest_path, arcname=master_nest_name)
        zf.write(readme_path, arcname="README_Specs.txt")
        for src, dst in indiv_files:
            zf.write(src, arcname=dst)

    print(f"Done! Generated: {zip_path}")
    print(f"  - Slats: {n_slats} columns x {n_splits} vertical piece(s) = {len(segments)} total parts")
    print(f"  - Sheets required ({int(sheet_l)}x{int(sheet_w)} mm): {num_sheets}")


def interactive_prompt():
    print("=== Parametric Wave Wall Generator ===")
    def ask_float(prompt, default):
        val = input(f"{prompt} [{default}]: ").strip()
        return float(val) if val else float(default)

    wall_w = ask_float("Wall width in mm", 5000)
    wall_h = ask_float("Wall height in mm", 2400)
    slat_thick = ask_float("Slat thickness in mm", 18)
    slat_gap = ask_float("Gap between slats in mm", 12)
    min_depth = ask_float("Minimum relief depth in mm", 50)
    max_depth = ask_float("Maximum relief depth in mm", 250)
    sheet_l = ask_float("CNC sheet length in mm", 2440)
    sheet_w = ask_float("CNC sheet width in mm", 1220)
    cleats_in = input("Include rear French cleat pockets? (y/n) [y]: ").strip().lower()
    use_cleats = (cleats_in != "n")
    seed_phase = ask_float("Wave pattern phase shift (0.0 to 1.0)", 0.0)

    generate_parametric_wall(
        wall_w=wall_w, wall_h=wall_h, slat_thick=slat_thick, slat_gap=slat_gap,
        min_depth=min_depth, max_depth=max_depth, sheet_l=sheet_l, sheet_w=sheet_w,
        use_cleats=use_cleats, seed_phase=seed_phase
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Generate custom-dimension parametric wave wall STL, DXF, and nested sheets.")
    parser.add_argument("--width", type=float, help="Wall width in mm (e.g. 5000)")
    parser.add_argument("--height", type=float, help="Wall height in mm (e.g. 2400)")
    parser.add_argument("--thickness", type=float, default=18.0, help="Slat thickness in mm (default: 18)")
    parser.add_argument("--gap", type=float, default=12.0, help="Gap between slats in mm (default: 12)")
    parser.add_argument("--min-depth", type=float, default=50.0, help="Minimum protrusion depth in mm (default: 50)")
    parser.add_argument("--max-depth", type=float, default=250.0, help="Maximum protrusion depth in mm (default: 250)")
    parser.add_argument("--sheet-length", type=float, default=2440.0, help="CNC sheet length in mm (default: 2440)")
    parser.add_argument("--sheet-width", type=float, default=1220.0, help="CNC sheet width in mm (default: 1220)")
    parser.add_argument("--no-cleats", action="store_true", help="Disable rear French cleat pockets")
    parser.add_argument("--phase", type=float, default=0.0, help="Wave phase shift (0.0 - 1.0) to vary the wave pattern")
    parser.add_argument("--out-dir", type=str, default="output_parametric_wall", help="Output folder path")

    args = parser.parse_args()
    if args.width is not None and args.height is not None:
        generate_parametric_wall(
            wall_w=args.width, wall_h=args.height, slat_thick=args.thickness, slat_gap=args.gap,
            min_depth=args.min_depth, max_depth=args.max_depth, sheet_l=args.sheet_length,
            sheet_w=args.sheet_width, use_cleats=not args.no_cleats, seed_phase=args.phase,
            out_dir=args.out_dir
        )
    else:
        interactive_prompt()
