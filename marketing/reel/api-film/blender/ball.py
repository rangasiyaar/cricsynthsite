"""Scene 5 of the API film (8 s, 240 frames at 30 fps, 1080x1920): a cricket ball in a dark room, the camera pushing
in on the seam; then the ball's path splits into branching trajectories, possible outcomes, in brand steel blue and
clay. Cycles on the CPU (works on GitHub's runners), denoised.

  blender -b -P ball.py -- --out frames --start 0 --end 240 [--samples 32] [--scale 1.0]
  python ball.py --out frames ...          (with the `bpy` module from PyPI)
"""
import argparse
import math
import sys

import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
ap = argparse.ArgumentParser()
ap.add_argument("--out", required=True)
ap.add_argument("--start", type=int, default=0)
ap.add_argument("--end", type=int, default=240)
ap.add_argument("--samples", type=int, default=32)
ap.add_argument("--scale", type=float, default=1.0, help="resolution scale: 1.0 = 1080x1920, 2.0 = 4K")
args = ap.parse_args(argv)

FRAMES = 240
STEEL, STEEL2, CLAY = (0.58, 0.74, 0.89), (0.35, 0.50, 0.65), (0.85, 0.54, 0.37)


def srgb(c):           # brand colours are sRGB; Blender works in linear
    return tuple((x / 12.92) if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = "CYCLES"
sc.cycles.device = "CPU"
sc.cycles.samples = args.samples
sc.cycles.use_denoising = True
sc.cycles.max_bounces = 6
sc.render.resolution_x, sc.render.resolution_y = int(1080 * args.scale), int(1920 * args.scale)
sc.render.fps = 30
sc.frame_start, sc.frame_end = 0, FRAMES - 1
sc.render.use_motion_blur = True
sc.render.motion_blur_shutter = 0.5
sc.render.image_settings.file_format = "PNG"
sc.render.image_settings.color_mode = "RGB"
sc.view_settings.view_transform = "AgX"
sc.view_settings.look = "AgX - Medium High Contrast"

# ---------- world: near-black, a faint steel ambience ----------
world = bpy.data.worlds.new("World")
sc.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (*srgb((0.035, 0.045, 0.055)), 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 0.6


def material(name, color, rough=0.5, coat=0.0, emit=None, strength=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*srgb(color), 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Coat Weight"].default_value = coat
    if emit:
        b.inputs["Emission Color"].default_value = (*srgb(emit), 1)
        b.inputs["Emission Strength"].default_value = strength
    return m, b


# ---------- the ball: polished red leather with a fine grain ----------
bpy.ops.mesh.primitive_uv_sphere_add(segments=128, ring_count=64, radius=1.0)
ball = bpy.context.object
bpy.ops.object.shade_smooth()
leather, bsdf = material("Leather", (0.36, 0.05, 0.035), rough=0.44, coat=0.18)
nt = leather.node_tree
noise = nt.nodes.new("ShaderNodeTexNoise")
noise.inputs["Scale"].default_value = 140
noise.inputs["Detail"].default_value = 6
bump = nt.nodes.new("ShaderNodeBump")
bump.inputs["Strength"].default_value = 0.08
nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
ball.data.materials.append(leather)

# the seam: a raised band round the middle, with two rows of stitches either side
seam_mat, _ = material("Seam", (0.82, 0.76, 0.66), rough=0.6)
bpy.ops.mesh.primitive_torus_add(major_radius=1.0, minor_radius=0.028, major_segments=192, minor_segments=12)
seam = bpy.context.object
seam.data.materials.append(seam_mat)
bpy.ops.object.shade_smooth()
stitch_parts = []
for row in (-1, 1):
    for k in range(64):
        a = 2 * math.pi * k / 64
        z = row * 0.055
        r = math.sqrt(max(0.0, 1.0 - z * z)) + 0.002
        bpy.ops.mesh.primitive_cylinder_add(radius=0.0075, depth=0.04, vertices=8,
                                            location=(r * math.cos(a), r * math.sin(a), z))
        st = bpy.context.object
        # lying on the leather, slanted across the seam like real stitching
        tangent, up = Vector((-math.sin(a), math.cos(a), 0)), Vector((0, 0, 1))
        st.rotation_euler = (tangent * 0.55 + up * row * 0.83).normalized().to_track_quat("Z", "Y").to_euler()
        st.data.materials.append(seam_mat)
        stitch_parts.append(st)
bpy.ops.object.select_all(action="DESELECT")
for o in stitch_parts:
    o.select_set(True)
bpy.context.view_layer.objects.active = stitch_parts[0]
bpy.ops.object.join()
stitches = bpy.context.object

# group the ball so it turns as one, seam upright like a bowler's release
pivot = bpy.data.objects.new("BallPivot", None)
sc.collection.objects.link(pivot)
for o in (ball, seam, stitches):
    o.parent = pivot
pivot.rotation_euler = (math.radians(90), math.radians(12), 0)
pivot.keyframe_insert("rotation_euler", frame=0)
pivot.rotation_euler = (math.radians(90), math.radians(12), math.radians(-150))
pivot.keyframe_insert("rotation_euler", frame=FRAMES - 1)
for fc in pivot.animation_data.action.fcurves:
    for kp in fc.keyframe_points:
        kp.interpolation = "LINEAR"

# ---------- the possible paths: thin glowing tubes that grow out of the ball ----------
paths = []
glow_steel, _ = material("PathSteel", STEEL, emit=STEEL, strength=2.5)
glow_clay, _ = material("PathClay", CLAY, emit=CLAY, strength=2.5)
N_PATHS = 9
for i in range(N_PATHS):
    cu = bpy.data.curves.new(f"path{i}", "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = 0.018 if i != N_PATHS // 2 else 0.03
    cu.bevel_resolution = 4
    sp = cu.splines.new("BEZIER")
    sp.bezier_points.add(2)
    spread = (i - (N_PATHS - 1) / 2) / ((N_PATHS - 1) / 2)          # -1 .. 1
    pts = [Vector((0, 0, -0.6)), Vector((0.5 * spread, -0.4, -1.9)),
           Vector((2.6 * spread, 0.6, -4.2 + 0.5 * abs(spread)))]
    for bp, p in zip(sp.bezier_points, pts):
        bp.co = p
        bp.handle_left_type = bp.handle_right_type = "AUTO"
    ob = bpy.data.objects.new(f"path{i}", cu)
    sc.collection.objects.link(ob)
    ob.data.materials.append(glow_clay if spread > 0.45 else glow_steel)
    # grow: bevel end 0 → 1, staggered
    cu.bevel_factor_end = 0.0
    cu.keyframe_insert("bevel_factor_end", frame=118 + i * 4)
    cu.bevel_factor_end = 1.0
    cu.keyframe_insert("bevel_factor_end", frame=168 + i * 4)
    paths.append(ob)

# ---------- light: warm key, steel rim, a low fill ----------
def area(name, loc, energy, color, size):
    ld = bpy.data.lights.new(name, "AREA")
    ld.energy, ld.size, ld.color = energy, size, srgb(color)
    ld.shape = "DISK"
    ob = bpy.data.objects.new(name, ld)
    sc.collection.objects.link(ob)
    ob.location = loc
    ob.rotation_euler = (Vector((0, 0, 0)) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    return ob

area("Key", (3.5, -3.0, 3.0), 900, (1.0, 0.92, 0.82), 2.5)
area("Rim", (-3.0, 2.5, 1.5), 1200, STEEL, 1.5)
area("Fill", (0.5, -4.0, -2.0), 120, (0.8, 0.85, 0.9), 4.0)

# ---------- camera: push in on the seam, then pull back as the paths appear ----------
cam_data = bpy.data.cameras.new("Cam")
cam_data.lens = 50
cam_data.dof.use_dof = True
cam_data.dof.aperture_fstop = 2.2
cam = bpy.data.objects.new("Cam", cam_data)
sc.collection.objects.link(cam)
sc.camera = cam
target = bpy.data.objects.new("Target", None)
sc.collection.objects.link(target)
cam_data.dof.focus_object = target
track = cam.constraints.new("TRACK_TO")
track.target, track.track_axis, track.up_axis = target, "TRACK_NEGATIVE_Z", "UP_Y"


def cam_key(f, loc, aim):
    cam.location = loc
    cam.keyframe_insert("location", frame=f)
    target.location = aim
    target.keyframe_insert("location", frame=f)

cam_key(0, (0.0, -7.5, 0.4), (0, 0, -0.3))
cam_key(105, (0.2, -2.6, 0.1), (0, 0, -0.05))            # close on the seam
cam_key(150, (0.1, -4.2, 0.1), (0, 0, -0.6))
cam_key(FRAMES - 1, (0.0, -11.0, 0.3), (0, 0, -1.9))      # wide: the paths fan out below the ball
for ob in (cam, target):
    for fc in ob.animation_data.action.fcurves:
        for kp in fc.keyframe_points:
            kp.interpolation = "BEZIER"
            kp.easing = "EASE_IN_OUT"

# ---------- render the requested frames ----------
import os
os.makedirs(args.out, exist_ok=True)
for f in range(args.start, min(args.end, FRAMES)):
    sc.frame_set(f)
    sc.render.filepath = os.path.join(args.out, f"f{f:04d}.png")
    bpy.ops.render.render(write_still=True)
    print(f"frame {f} done", flush=True)
