"""Jarvis Bridge for Blender (visible mode).
Run inside Blender, or let Jarvis start Blender with it. Jarvis listens on 127.0.0.1:9876
(this computer only) and understands only the fixed commands below, so it can't run arbitrary code.
In visible mode a cursor glides to what Jarvis is working on, with a label, and changes are animated."""
bl_info = {"name": "Jarvis Bridge", "author": "Mark", "version": (2, 0), "blender": (3, 0, 0),
           "category": "Interface", "description": "Lets the Jarvis web app control Blender, visibly"}

import bpy, bmesh, blf, gpu, json, math, mathutils, os, queue, threading
import base64, contextlib, hmac, io, tempfile, time, traceback
import numpy as np
from bpy_extras import view3d_utils
from gpu_extras.batch import batch_for_shader
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from mathutils import Vector

PORT = 9876
# Code mode only works when Jarvis starts Blender, because only then does it know this secret.
TOKEN = os.environ.get("JARVIS_BRIDGE_TOKEN", "")
DT = 0.02  # seconds per animation frame
jobs = queue.Queue()
state = {"visible": True}
cur = {"on": False, "x": 0.0, "y": 0.0, "label": "", "click": 0.0, "rp": None}

COLORS = {
    "red": (0.8, 0.05, 0.05), "green": (0.05, 0.6, 0.1), "blue": (0.05, 0.15, 0.8),
    "yellow": (0.9, 0.8, 0.05), "orange": (0.9, 0.35, 0.02), "purple": (0.45, 0.1, 0.7),
    "pink": (0.9, 0.3, 0.55), "white": (0.95, 0.95, 0.95), "black": (0.02, 0.02, 0.02),
    "gray": (0.4, 0.4, 0.4), "grey": (0.4, 0.4, 0.4), "brown": (0.3, 0.15, 0.05), "cyan": (0.05, 0.7, 0.8),
}


# ---------------- helpers ----------------
def num(a, key, default=None):
    v = a.get(key)
    return default if v is None else float(v)


def ease(t):
    return t * t * (3 - 2 * t)


def find(name):
    if not name:
        obj = bpy.context.view_layer.objects.active
        if obj is None:
            raise ValueError("No object specified and nothing is selected.")
        return obj
    for o in bpy.data.objects:
        if o.name.lower() == str(name).lower():
            return o
    for o in bpy.data.objects:
        if str(name).lower() in o.name.lower():
            return o
    raise ValueError(f'No object named "{name}".')


def object_mode():
    try:
        if bpy.context.object and bpy.context.object.mode != 'OBJECT':
            bpy.ops.object.mode_set(mode='OBJECT')
    except Exception:
        pass


def select(obj):
    try:
        for o in bpy.context.view_layer.objects:
            o.select_set(False)
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
    except Exception:
        pass


def paint(obj, color):
    rgb = COLORS.get(str(color).lower())
    if rgb is None:
        raise ValueError("Unknown color. Try: " + ", ".join(COLORS))
    rgba = (*rgb, 1.0)
    mat = bpy.data.materials.new(name=f"Jarvis_{color}")
    mat.diffuse_color = rgba
    try:
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes.get("Principled BSDF")
        if bsdf:
            bsdf.inputs["Base Color"].default_value = rgba
    except Exception:
        pass
    obj.data.materials.clear()
    obj.data.materials.append(mat)


# ---------------- the visible cursor ----------------
def view3d():
    for w in bpy.context.window_manager.windows:
        for area in w.screen.areas:
            if area.type == 'VIEW_3D':
                region = next((r for r in area.regions if r.type == 'WINDOW'), None)
                if region:
                    return area, region, area.spaces.active.region_3d
    return None


def redraw():
    for w in bpy.context.window_manager.windows:
        for area in w.screen.areas:
            if area.type == 'VIEW_3D':
                area.tag_redraw()


def screen_pos(world):
    v = view3d()
    if v is None:
        return None
    _, region, rv3d = v
    return view3d_utils.location_3d_to_region_2d(region, rv3d, Vector(world))


def glide(world, label, frames=28):
    """Move the cursor to a spot in the 3D world."""
    if not state["visible"]:
        return
    v = view3d()
    target = screen_pos(world) if v else None
    if target is None:
        return
    region = v[1]
    cur["rp"], cur["label"] = region.as_pointer(), label
    if not cur["on"]:
        cur["x"], cur["y"], cur["on"] = region.width * 0.85, region.height * 0.15, True
    sx, sy = cur["x"], cur["y"]
    for i in range(1, frames + 1):
        t = ease(i / frames)
        cur["x"], cur["y"] = sx + (target.x - sx) * t, sy + (target.y - sy) * t
        redraw()
        yield DT


def follow(obj):
    if cur["on"]:
        p = screen_pos(obj.location)
        if p is not None:
            cur["x"], cur["y"] = p.x, p.y


def click():
    if not (state["visible"] and cur["on"]):
        return
    for i in range(14):
        cur["click"] = 1 - i / 14
        redraw()
        yield DT
    cur["click"] = 0.0
    redraw()


def finish(msg):
    if cur["on"]:
        cur["label"] = msg
        redraw()
        yield 0.9
        if jobs.empty():  # keep the cursor if more work is queued
            cur["on"] = False
            redraw()


_shader = None


def draw_cursor():
    global _shader
    if not cur["on"]:
        return
    region = bpy.context.region
    if region is None or region.as_pointer() != cur["rp"]:
        return
    if _shader is None:
        for n in ("UNIFORM_COLOR", "2D_UNIFORM_COLOR"):
            try:
                _shader = gpu.shader.from_builtin(n)
                break
            except Exception:
                pass
    x, y = cur["x"], cur["y"]

    def shape(points, color, kind="TRIS"):
        batch = batch_for_shader(_shader, kind, {"pos": points})
        _shader.bind()
        _shader.uniform_float("color", color)
        batch.draw(_shader)

    gpu.state.blend_set('ALPHA')
    arrow = lambda ox, oy: [(x + ox, y + oy), (x + ox, y + oy - 20), (x + ox + 6, y + oy - 15),
                            (x + ox, y + oy), (x + ox + 6, y + oy - 15), (x + ox + 14, y + oy - 14)]
    shape(arrow(1, -1), (0, 0, 0, 0.6))
    shape(arrow(0, 0), (0.36, 0.78, 0.84, 1.0))
    if cur["click"] > 0:
        import math
        r = 10 + (1 - cur["click"]) * 26
        ring = [(x + r * math.cos(k / 32 * 6.2832), y + r * math.sin(k / 32 * 6.2832)) for k in range(33)]
        try: gpu.state.line_width_set(2.0)
        except Exception: pass
        shape(ring, (0.36, 0.78, 0.84, cur["click"]), "LINE_STRIP")
    text = cur["label"]
    if text:
        try: blf.size(0, 14.0)
        except TypeError: blf.size(0, 14, 72)
        w, h = blf.dimensions(0, text)
        bx, by, p = x + 16, y - 36, 7
        shape([(bx, by), (bx + w + 2 * p, by), (bx + w + 2 * p, by + h + 2 * p),
               (bx, by), (bx + w + 2 * p, by + h + 2 * p), (bx, by + h + 2 * p)], (0.05, 0.07, 0.1, 0.85))
        blf.color(0, 0.86, 0.9, 0.94, 1.0)
        blf.position(0, bx + p, by + p + 1, 0)
        blf.draw(0, text)
    gpu.state.blend_set('NONE')


# ---------------- commands (generators: each yield is one animation step) ----------------
def cmd_add(a):
    t = str(a.get("type", "cube")).lower()
    size = num(a, "size", 2.0)
    loc = (num(a, "x", 0.0), num(a, "y", 0.0), num(a, "z", 0.0))
    if t not in ("cube", "sphere", "cylinder", "cone", "plane", "torus", "monkey"):
        raise ValueError("Shape must be cube, sphere, cylinder, cone, plane, torus or monkey.")
    yield from glide(loc, f"Adding {t}")
    yield from click()
    object_mode()
    if t == "cube": bpy.ops.mesh.primitive_cube_add(size=size, location=loc)
    elif t == "sphere": bpy.ops.mesh.primitive_uv_sphere_add(radius=size / 2, location=loc)
    elif t == "cylinder": bpy.ops.mesh.primitive_cylinder_add(radius=size / 2, depth=size, location=loc)
    elif t == "cone": bpy.ops.mesh.primitive_cone_add(radius1=size / 2, depth=size, location=loc)
    elif t == "plane": bpy.ops.mesh.primitive_plane_add(size=size, location=loc)
    elif t == "torus": bpy.ops.mesh.primitive_torus_add(major_radius=size / 2, minor_radius=size / 8, location=loc)
    else: bpy.ops.mesh.primitive_monkey_add(size=size, location=loc)
    obj = bpy.context.active_object
    if a.get("name"): obj.name = str(a["name"])
    if a.get("color"): paint(obj, a["color"])
    if state["visible"]:  # grow in
        final = tuple(obj.scale)
        obj.scale = (0.001, 0.001, 0.001)
        for i in range(1, 19):
            k = max(ease(i / 18), 0.001)
            obj.scale = tuple(s * k for s in final)
            redraw()
            yield DT
    yield from finish(f"Added {obj.name}")
    return f"Added {obj.name}."


def cmd_mesh(a):
    """Build a custom shape from points and faces (data only, no code is run)."""
    verts = [tuple(float(c) for c in v) for v in a.get("vertices") or []]
    faces = [[int(i) for i in f] for f in a.get("faces") or []]
    if not 3 <= len(verts) <= 5000 or any(len(v) != 3 for v in verts):
        raise ValueError("Give 3 to 5000 vertices, each [x, y, z].")
    if not 1 <= len(faces) <= 5000:
        raise ValueError("Give 1 to 5000 faces.")
    for f in faces:
        if len(f) < 3 or len(set(f)) != len(f) or not all(0 <= i < len(verts) for i in f):
            raise ValueError("Each face needs 3 or more different, valid vertex numbers.")
    loc = (num(a, "x", 0.0), num(a, "y", 0.0), num(a, "z", 0.0))
    name = str(a.get("name") or "Shape")
    yield from glide(loc, f"Building {name}")
    yield from click()
    object_mode()
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.validate()
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = loc
    select(obj)
    if a.get("color"): paint(obj, a["color"])
    redraw()
    yield from finish(f"Added {obj.name}")
    return f"Added {obj.name}."


def cmd_modify(a):
    obj = find(a.get("name"))
    s_loc, s_scale, s_rot = list(obj.location), list(obj.scale), list(obj.rotation_euler)
    e_loc, e_scale, e_rot, done = list(s_loc), list(s_scale), list(s_rot), []
    for i, k in enumerate(("x", "y", "z")):
        if a.get(k) is not None: e_loc[i] = float(a[k]); done.append("moved")
    if a.get("scale") is not None:
        e_scale = [float(a["scale"])] * 3; done.append("scaled")
    for i, k in enumerate(("rotate_x", "rotate_y", "rotate_z")):
        if a.get(k) is not None: e_rot[i] = float(a[k]) * 3.14159265 / 180; done.append("rotated")
    yield from glide(s_loc, f"Selecting {obj.name}")
    yield from click()
    select(obj)
    n = 30 if state["visible"] else 1
    if done:
        cur["label"] = f"{obj.name}: " + ", ".join(dict.fromkeys(done))
    for i in range(1, n + 1):
        k = ease(i / n)
        obj.location = [s + (e - s) * k for s, e in zip(s_loc, e_loc)]
        obj.scale = [s + (e - s) * k for s, e in zip(s_scale, e_scale)]
        obj.rotation_euler = [s + (e - s) * k for s, e in zip(s_rot, e_rot)]
        if state["visible"]:
            follow(obj); redraw(); yield DT
    if a.get("color"):
        cur["label"] = f"Painting {obj.name} {a['color']}"
        yield from click()
        paint(obj, a["color"]); done.append("recolored")
        redraw()
    yield from finish(f"{obj.name}: done")
    return f"{obj.name}: " + (", ".join(dict.fromkeys(done)) or "nothing to change") + "."


def shrink_and_remove(objs, frames):
    starts = [(o, list(o.scale)) for o in objs]
    if state["visible"]:
        for i in range(1, frames + 1):
            k = 1 - ease(i / frames) * 0.999
            for o, s in starts:
                o.scale = [v * k for v in s]
            redraw()
            yield DT
    for o, _ in starts:
        bpy.data.objects.remove(o, do_unlink=True)
    redraw()


def cmd_delete(a):
    obj = find(a.get("name")); n = obj.name
    yield from glide(obj.location, f"Deleting {n}")
    yield from click()
    select(obj)
    yield from shrink_and_remove([obj], 14)
    yield from finish(f"Deleted {n}")
    return f"Deleted {n}."


def cmd_list(a):
    return "\n".join(f"{o.name} ({o.type.lower()}) at {tuple(round(v, 2) for v in o.location)}" for o in bpy.data.objects) or "The scene is empty."
    yield  # makes this a generator


def cmd_clear(a):
    meshes = [o for o in bpy.data.objects if o.type == "MESH"]
    if meshes:
        yield from glide(meshes[0].location, "Clearing the scene")
        yield from click()
        yield from shrink_and_remove(meshes, 16)
    yield from finish("Scene cleared")
    return f"Removed {len(meshes)} objects. Camera and lights kept."


def cmd_render(a):
    scene = bpy.context.scene
    if scene.camera is None: raise ValueError("There is no camera in the scene.")
    path = os.path.join(os.path.expanduser("~"), "jarvis_render.png")
    scene.render.filepath = path
    yield 0.05
    bpy.ops.render.render(write_still=True)
    return f"Rendered to {path}"


def cmd_inspect(a):
    """Render three views into one picture for the AI to check, then restore the scene."""
    scene = bpy.context.scene
    objs = [o for o in scene.objects if o.type in {"MESH", "CURVE", "SURFACE", "FONT", "META"} and not o.hide_render and not o.get("jarvis_stage")]
    if not objs:
        raise ValueError("There is nothing to inspect.")
    yield 0.05
    bpy.context.view_layer.update()
    pts = [o.matrix_world @ Vector(c) for o in objs for c in o.bound_box]
    low = Vector([min(p[i] for p in pts) for i in range(3)])
    high = Vector([max(p[i] for p in pts) for i in range(3)])
    mid, radius = (low + high) / 2, max((high - low).length / 2, 0.01)
    r = scene.render
    keep = [(r, k, getattr(r, k)) for k in ("engine", "resolution_x", "resolution_y", "resolution_percentage", "filepath")]
    keep += [(r.image_settings, "file_format", r.image_settings.file_format), (scene, "camera", scene.camera),
             (scene, "world", scene.world)]
    temp, images = [], []
    def add(data):
        o = bpy.data.objects.new("JarvisInspect", data)
        scene.collection.objects.link(o)
        temp.append(o)
        return o
    try:
        world = bpy.data.worlds.new("JarvisInspect")
        world.use_nodes = True
        world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.35, 0.37, 0.4, 1)
        scene.world = world
        for rot, power in (((45, 0, 35), 3.0), ((60, 0, -70), 1.2)):
            light = bpy.data.lights.new("JarvisInspect", "SUN")
            light.energy = power
            add(light).rotation_euler = [math.radians(v) for v in rot]
        cam = add(bpy.data.cameras.new("JarvisInspect"))
        cam.data.lens, cam.data.clip_start, cam.data.clip_end = 50, radius / 100, radius * 20
        scene.camera = cam
        if bpy.app.background:  # no GPU window: Cycles on the CPU
            r.engine = "CYCLES"
            scene.cycles.samples = 16
        else:
            for engine in ("BLENDER_EEVEE_NEXT", "BLENDER_EEVEE"):
                try:
                    r.engine = engine
                    break
                except TypeError:
                    pass
        r.resolution_x, r.resolution_y, r.resolution_percentage = 512, 384, 100
        r.image_settings.file_format = "PNG"
        with tempfile.TemporaryDirectory() as folder:
            for i, view in enumerate(((1, -1, 0.6), (0, -1, 0.05), (1, 0, 0.05))):
                direction = Vector(view).normalized()
                cam.location = mid + direction * radius * 3.9
                cam.rotation_euler = direction.to_track_quat("Z", "Y").to_euler()
                r.filepath = os.path.join(folder, f"{i}.png")
                bpy.ops.render.render(write_still=True)
                img = bpy.data.images.load(r.filepath)
                px = np.empty(512 * 384 * 4, dtype=np.float32)
                img.pixels.foreach_get(px)
                images.append(px.reshape(384, 512, 4))
                bpy.data.images.remove(img)
                yield DT
            sheet = bpy.data.images.new("JarvisSheet", 1536, 384, alpha=True)
            sheet.pixels.foreach_set(np.concatenate(images, axis=1).ravel())
            sheet.filepath_raw, sheet.file_format = os.path.join(folder, "sheet.png"), "PNG"
            sheet.save()
            bpy.data.images.remove(sheet)
            with open(os.path.join(folder, "sheet.png"), "rb") as f:
                data = base64.b64encode(f.read()).decode()
    finally:
        for target, key, value in keep:
            setattr(target, key, value)
        for o in temp:
            block = o.data
            bpy.data.objects.remove(o)
            (bpy.data.cameras if isinstance(block, bpy.types.Camera) else bpy.data.lights).remove(block)
        if "world" in locals():
            bpy.data.worlds.remove(world)
    size = [round(v, 2) for v in high - low]
    return {"text": f"Image, left to right: three-quarter, front, side. {len(objs)} objects, size {size} m.",
            "image": {"mime": "image/png", "data": data}}


def cmd_finish(a):
    """Floor, lights, camera and render settings, then save a .blend and a .glb."""
    style = a.get("style") if a.get("style") in ("studio", "outdoor", "dramatic") else "studio"
    scene = bpy.context.scene
    object_mode()
    for o in [o for o in bpy.data.objects if o.get("jarvis_stage")]:
        bpy.data.objects.remove(o)
    objs = [o for o in scene.objects if o.type in {"MESH", "CURVE"}]
    if not objs:
        raise ValueError("There is nothing to stage.")
    yield 0.05
    bpy.context.view_layer.update()
    pts = [o.matrix_world @ Vector(c) for o in objs for c in o.bound_box]
    low = Vector([min(p[i] for p in pts) for i in range(3)])
    high = Vector([max(p[i] for p in pts) for i in range(3)])
    mid, radius = (low + high) / 2, max((high - low).length / 2, 0.01)

    def add(name, data, location=(0, 0, 0)):
        o = bpy.data.objects.new(name, data)
        o["jarvis_stage"] = True
        o.location = location
        scene.collection.objects.link(o)
        return o

    sky, sun, floor_rgb = {"studio": ((.5, .5, .52), 2.5, (.5, .5, .5)), "outdoor": ((.35, .55, .9), 4, (.18, .2, .12)),
                           "dramatic": ((.01, .01, .015), 5, (.03, .03, .03))}[style]
    world = scene.world = bpy.data.worlds.new("JarvisWorld")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (*sky, 1)
    for rot, power in (((48, 0, 35), sun), ((65, 0, -65), sun * .3), ((55, 0, 160), sun * .5)):
        light = bpy.data.lights.new("JarvisLight", "SUN")
        light.energy = power
        add("JarvisLight", light).rotation_euler = [math.radians(v) for v in rot]
    mesh = bpy.data.meshes.new("JarvisFloor")
    e, z = radius * 30, low.z - .002
    mesh.from_pydata([(-e, -e, z), (e, -e, z), (e, e, z), (-e, e, z)], [], [(0, 1, 2, 3)])
    mesh.materials.append(make_material("JarvisFloor", {"rgb": floor_rgb, "metallic": 0, "roughness": .7, "material": None}))
    add("JarvisFloor", mesh)
    direction = Vector((1, -1, .55)).normalized()
    cam = add("JarvisCamera", bpy.data.cameras.new("JarvisCamera"), mid + direction * radius * 3.7)
    cam.data.lens, cam.data.clip_end = 50, radius * 100
    cam.rotation_euler = direction.to_track_quat("Z", "Y").to_euler()
    scene.camera = cam
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 64
    scene.render.resolution_x, scene.render.resolution_y = 1600, 1200
    stem = "".join(c for c in str(a.get("name") or "model") if c.isalnum() or c in "-_")[:40] or "model"
    folder = os.path.join(os.path.expanduser("~"), "jarvis_projects")
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, f"{stem}_{time.strftime('%Y%m%d_%H%M%S')}")
    bpy.ops.wm.save_as_mainfile(filepath=path + ".blend", copy=True)
    bpy.ops.export_scene.gltf(filepath=path + ".glb")
    return f"Staged with {style} lighting. Saved {path}.blend and .glb"


def cmd_mode(a):
    state["visible"] = bool(a.get("visible", True))
    return "Visible mode on: you can watch Jarvis work." if state["visible"] else "Visible mode off: changes happen instantly."
    yield


def cmd_code(a):
    """Run Python the user has approved. Only reachable with the secret token."""
    code = str(a.get("code") or "")
    if not code.strip() or len(code) > 50000:
        raise ValueError("Give between 1 and 50000 characters of Python.")
    out = io.StringIO()
    try:
        with contextlib.redirect_stdout(out):
            exec(compile(code, "<jarvis>", "exec"), {"bpy": bpy, "__name__": "jarvis_code"})
    except Exception:
        raise ValueError((out.getvalue() + traceback.format_exc(limit=3))[-1500:])
    redraw()
    return (out.getvalue().strip() or "Code ran with no output.")[:4000]
    yield


# ---------------- design: a whole object from a checked parts plan ----------------
SHAPES = ("box", "cylinder", "cone", "sphere", "torus", "lathe", "tube", "extrude")


def vec3(v, what, positive=False):
    if not isinstance(v, (list, tuple)) or len(v) != 3:
        raise ValueError(f"{what} needs three numbers.")
    out = [float(n) for n in v]
    if not all(-1000 <= n <= 1000 for n in out) or (positive and not all(n >= 0.001 for n in out)):
        raise ValueError(f"{what} is out of range.")
    return out


def rgb_of(color):
    text = str(color or "gray").lower()
    if text in COLORS:
        return COLORS[text]
    if len(text) == 7 and text[0] == "#":
        srgb = [int(text[i:i + 2], 16) / 255 for i in (1, 3, 5)]
        return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb)
    raise ValueError(f'Unknown color "{color}". Use a name or #rrggbb.')


def points(v, width, least, what):
    if not isinstance(v, list) or not least <= len(v) <= 100 or any(not isinstance(p, list) or len(p) != width for p in v):
        raise ValueError(f"{what} needs {least} to 100 points of {width} numbers.")
    out = [[float(n) for n in p] for p in v]
    if not all(-1000 <= n <= 1000 for p in out for n in p):
        raise ValueError(f"{what} is out of range.")
    return out


def check_plan(a):
    name = str(a.get("name") or "").strip()[:40]
    parts = a.get("parts")
    if not name or not isinstance(parts, list) or not 1 <= len(parts) <= 100:
        raise ValueError("Give a name and 1 to 100 parts.")
    plan = []
    for i, p in enumerate(parts):
        shape = p.get("shape")
        if shape not in SHAPES:
            raise ValueError(f"Part {i + 1}: shape must be one of {', '.join(SHAPES)}.")
        label, extra = f"Part {i + 1}", {}
        if shape == "lathe":
            extra["profile"] = points(p.get("profile"), 2, 2, f"{label} profile")
            r = max(q[0] for q in extra["profile"])
            zs = [q[1] for q in extra["profile"]]
            if min(q[0] for q in extra["profile"]) < 0 or r <= 0:
                raise ValueError(f"{label} profile radius must be 0 or more.")
            size = [2 * r, 2 * r, max(max(zs) - min(zs), 0.001)]
        elif shape == "tube":
            extra["path"] = points(p.get("path"), 3, 2, f"{label} path")
            radius = float(p.get("radius") or 0)
            if not 0.001 <= radius <= 100:
                raise ValueError(f"{label} needs a radius.")
            extra["radius"], size = radius, [2 * radius] * 3
        elif shape == "extrude":
            extra["outline"] = points(p.get("outline"), 2, 3, f"{label} outline")
            thick = float(p.get("thickness") or 0)
            if not 0.001 <= thick <= 100:
                raise ValueError(f"{label} needs a thickness.")
            span = [max(q[k] for q in extra["outline"]) - min(q[k] for q in extra["outline"]) for k in (0, 1)]
            extra["thickness"], size = thick, [max(span[0], 0.001), max(span[1], 0.001), thick]
        else:
            size = vec3(p.get("size"), f"{label} size", True)
        extra["taper"] = max(0.05, min(float(1 if p.get("taper") is None else p["taper"]), 5.0))
        extra["soft"] = bool(p.get("soft"))
        bevel = p.get("bevel")
        bevel = min(size) * 0.08 if bevel is None else max(0.0, min(float(bevel), min(size) * 0.45))
        plan.append({
            "name": str(p.get("name") or f"{shape}{i + 1}")[:40], "shape": shape, "size": size, "bevel": bevel,
            "position": vec3(p.get("position"), f"Part {i + 1} position"),
            "rotation": vec3(p.get("rotation") or [0, 0, 0], f"Part {i + 1} rotation"),
            "rgb": rgb_of(p.get("color")),
            "metallic": max(0.0, min(float(p.get("metallic") or 0), 1.0)),
            "roughness": max(0.0, min(float(0.5 if p.get("roughness") is None else p["roughness"]), 1.0)),
            "mirror": (bool(p.get("mirror_x")), bool(p.get("mirror_y"))), **extra, **extras(p, label),
        })
    return name, plan


# name: metallic, roughness, noise scale, noise stretch, shade variation, bump, extra inputs
MATERIALS = {
    "wood": (0, .45, 6, (1, 12, 12), .45, .15, {}),
    "leather": (0, .5, 90, (1, 1, 1), .15, .35, {}),
    "rubber": (0, .85, 60, (1, 1, 1), .05, .15, {}),
    "fabric": (0, .95, 180, (1, 1, 1), .2, .4, {}),
    "concrete": (0, .9, 12, (1, 1, 1), .25, .3, {}),
    "metal": (1, .28, 3, (1, 1, 40), .08, .02, {}),
    "car_paint": (.6, .25, 1, (1, 1, 1), 0, 0, {"Coat Weight": 1, "Coat Roughness": .03}),
    "plastic": (0, .35, 1, (1, 1, 1), 0, 0, {}),
    "glass": (0, .03, 1, (1, 1, 1), 0, 0, {"Transmission Weight": 1, "IOR": 1.45}),
}


def make_material(name, p):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*p["rgb"], 1)
    mat.use_nodes = True
    tree = mat.node_tree
    bsdf = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
    preset = MATERIALS.get(p["material"])
    values = {"Base Color": (*p["rgb"], 1), "Metallic": p["metallic"], "Roughness": p["roughness"]}
    values.update(preset[6] if preset else {})
    for key, value in values.items():
        if key in bsdf.inputs:  # some names differ before Blender 4.0
            bsdf.inputs[key].default_value = value
    if not preset or not (preset[4] or preset[5]):
        return mat
    scale, stretch, shade, bump = preset[2:6]
    new, link = tree.nodes.new, tree.links.new
    coord, mapping, noise = new("ShaderNodeTexCoord"), new("ShaderNodeMapping"), new("ShaderNodeTexNoise")
    mapping.inputs["Scale"].default_value = stretch
    noise.inputs["Scale"].default_value, noise.inputs["Detail"].default_value = scale, 6
    link(coord.outputs["Object"], mapping.inputs["Vector"])
    link(mapping.outputs["Vector"], noise.inputs["Vector"])
    ramp = new("ShaderNodeValToRGB")
    for stop, pos, k in zip(ramp.color_ramp.elements, (.35, .65), (1 - shade, 1 + shade)):
        stop.position, stop.color = pos, (*(min(c * k, 1) for c in p["rgb"]), 1)
    link(noise.outputs["Fac"], ramp.inputs["Fac"])
    link(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    node = new("ShaderNodeBump")
    node.inputs["Strength"].default_value, node.inputs["Distance"].default_value = bump, .01
    link(noise.outputs["Fac"], node.inputs["Height"])
    link(node.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def extras(p, label):
    """Checked material, holes, repeats, wall thickness and smoothing for one part."""
    kind = p.get("material")
    if kind and kind not in MATERIALS:
        raise ValueError(f"{label} material must be one of {', '.join(MATERIALS)}.")
    cuts = []
    for c in (p.get("cuts") or [])[:20]:
        if c.get("shape") not in ("box", "cylinder"):
            raise ValueError(f"{label} cuts must be box or cylinder.")
        cuts.append({"name": "cut", "shape": c["shape"], "size": vec3(c.get("size"), f"{label} cut size", True),
                     "position": vec3(c.get("position"), f"{label} cut position"),
                     "rotation": vec3(c.get("rotation") or [0, 0, 0], f"{label} cut rotation"), "taper": 1})
    array = p.get("array")
    if array:
        array = (max(1, min(int(array.get("count", 1)), 100)), vec3(array.get("offset"), f"{label} array offset"))
    return {"material": kind, "cuts": cuts, "array": array,
            "solidify": max(0.0, min(float(p.get("solidify") or 0), 1.0)),
            "subdivide": max(0, min(int(p.get("subdivide") or 0), 3))}


def cut_holes(mesh, p):
    """Subtract each cutter from the mesh. Cut positions are relative to the part."""
    base = bpy.data.objects.new("JarvisBase", mesh)
    bpy.context.collection.objects.link(base)
    cutters = []
    for c in p["cuts"]:
        o = bpy.data.objects.new("JarvisCut", part_mesh(c))
        o.location, o.rotation_euler = c["position"], [math.radians(v) for v in c["rotation"]]
        bpy.context.collection.objects.link(o)
        mod = base.modifiers.new("Cut", "BOOLEAN")
        mod.object, mod.operation, mod.solver = o, "DIFFERENCE", "EXACT"
        cutters.append(o)
    bpy.context.view_layer.update()
    result = bpy.data.meshes.new_from_object(base.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    for o in cutters + [base]:
        data = o.data
        bpy.data.objects.remove(o)
        bpy.data.meshes.remove(data)
    return result


def tube_mesh(name, p):
    """A round rod that bends smoothly through the path points."""
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions, curve.use_fill_caps = "3D", True
    curve.bevel_depth, curve.bevel_resolution = p["radius"], 6
    line = curve.splines.new("BEZIER")
    line.bezier_points.add(len(p["path"]) - 1)
    for point, co in zip(line.bezier_points, p["path"]):
        point.co = co
        point.handle_left_type = point.handle_right_type = "AUTO"
    temp = bpy.data.objects.new(name, curve)
    bpy.context.collection.objects.link(temp)
    mesh = bpy.data.meshes.new_from_object(temp.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(temp)
    bpy.data.curves.remove(curve)
    for f in mesh.polygons:
        f.use_smooth = len(f.vertices) <= 4
    return mesh


def part_mesh(p):
    name, shape, size = p["name"], p["shape"], p["size"]
    if shape == "tube":
        return tube_mesh(name, p)
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    if shape == "box":
        bmesh.ops.create_cube(bm, size=1)
    elif shape in ("cylinder", "cone"):
        bmesh.ops.create_cone(bm, cap_ends=True, segments=48, radius1=0.5,
                              radius2=0.5 if shape == "cylinder" else 0, depth=1)
    elif shape == "sphere":
        bmesh.ops.create_uvsphere(bm, u_segments=48, v_segments=24, radius=0.5)
    elif shape == "lathe":  # spin a [radius, height] outline around the z axis
        n = 64
        rings = [[bm.verts.new((r * math.cos(i * math.tau / n), r * math.sin(i * math.tau / n), z))
                  for i in range(n)] for r, z in p["profile"]]
        for low, high in zip(rings, rings[1:]):
            for i in range(n):
                bm.faces.new((low[i], low[(i + 1) % n], high[(i + 1) % n], high[i]))
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.00001)
    elif shape == "extrude":  # a flat [x, y] outline given a thickness
        half = p["thickness"] / 2
        face = bm.faces.new([bm.verts.new((x, y, -half)) for x, y in p["outline"]])
        top = bmesh.ops.extrude_face_region(bm, geom=[face])["geom"]
        bmesh.ops.translate(bm, vec=(0, 0, 2 * half), verts=[v for v in top if isinstance(v, bmesh.types.BMVert)])
    else:  # torus: a ring lying flat
        n, m, tube = 48, 16, 0.12
        rings = [[bm.verts.new(((0.5 - tube + tube * math.cos(v)) * math.cos(u),
                                (0.5 - tube + tube * math.cos(v)) * math.sin(u), 0.5 * math.sin(v)))
                  for v in (j * math.tau / m for j in range(m))] for u in (i * math.tau / n for i in range(n))]
        for i in range(n):
            for j in range(m):
                bm.faces.new((rings[i][j], rings[(i + 1) % n][j], rings[(i + 1) % n][(j + 1) % m], rings[i][(j + 1) % m]))
    if shape not in ("lathe", "extrude"):  # those are already in meters
        bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if p["taper"] != 1 and shape in ("box", "cylinder", "extrude"):
        zs = [v.co.z for v in bm.verts]
        bottom, height = min(zs), max(zs) - min(zs)
        for v in bm.verts:
            k = 1 + (p["taper"] - 1) * (v.co.z - bottom) / height
            v.co.x, v.co.y = v.co.x * k, v.co.y * k
    if shape in ("cylinder", "cone", "sphere", "torus", "lathe"):
        for f in bm.faces:
            f.smooth = len(f.verts) <= 4  # keep flat caps flat
        for e in bm.edges:
            if len(e.link_faces) == 2 and e.calc_face_angle(0) > 0.7:
                e.smooth = False
    bm.to_mesh(mesh)
    bm.free()
    return mesh


def floating_parts(objs):
    """Names of parts not connected, directly or through other parts, to the lowest one (bounding boxes)."""
    boxes = []
    for o in objs:
        pts = [o.matrix_world @ Vector(c) for c in o.bound_box]
        boxes.append(([min(p[i] for p in pts) for i in range(3)], [max(p[i] for p in pts) for i in range(3)]))
    low = min(b[0][2] for b in boxes)
    held = {i for i, b in enumerate(boxes) if b[0][2] <= low + 0.005}
    todo = list(held)
    while todo:
        a = boxes[todo.pop()]
        for j, b in enumerate(boxes):
            if j not in held and all(a[0][k] <= b[1][k] + 0.005 and b[0][k] <= a[1][k] + 0.005 for k in range(3)):
                held.add(j)
                todo.append(j)
    return [o.name for i, o in enumerate(objs) if i not in held], boxes


def cmd_design(a):
    name, plan = check_plan(a)  # everything is checked before the scene changes
    object_mode()
    old = next((o for o in bpy.data.objects if o.type == "EMPTY" and o.get("jarvis_design") == name), None)
    if old:  # same name: replace the earlier version
        for o in list(old.children) + [old]:
            bpy.data.objects.remove(o, do_unlink=True)
    root = bpy.data.objects.new(name, None)
    root["jarvis_design"] = name
    bpy.context.collection.objects.link(root)
    objs = []
    for p in plan:
        mat = make_material(f"{name}_{p['name']}", p)
        mx, my = p["mirror"]
        spots = [(sx, sy) for sx in ((1, -1) if mx else (1,)) for sy in ((1, -1) if my else (1,))]
        for sx, sy in spots:
            x, y, z = p["position"]
            rx, ry, rz = (math.radians(v) for v in p["rotation"])
            loc = (x * sx, y * sy, z)
            yield from glide(loc, f"Building {p['name']}", 12)
            mesh = part_mesh(p)
            if p["cuts"]:
                mesh = cut_holes(mesh, p)
            if sx < 0 or sy < 0:  # mirror the shape itself, not only its position
                mesh.transform(mathutils.Matrix.Diagonal((sx, sy, 1, 1)))
                if sx * sy < 0:
                    mesh.flip_normals()
            mesh.materials.append(mat)
            obj = bpy.data.objects.new(p["name"], mesh)
            obj.location = loc
            obj.rotation_euler = (rx * sy, ry * sx, rz * sx * sy)
            obj.parent = root
            if p["bevel"] > 0 and p["shape"] in ("box", "cylinder", "cone", "extrude"):
                mod = obj.modifiers.new("Bevel", "BEVEL")
                mod.width, mod.segments, mod.limit_method = p["bevel"], 3, "ANGLE"
            if p["soft"] and p["shape"] in ("box", "extrude"):  # puffy, for cushions and padding
                if "Bevel" in obj.modifiers:
                    obj.modifiers["Bevel"].width = min(p["size"]) * 0.3
                sub = obj.modifiers.new("Soft", "SUBSURF")
                sub.levels = sub.render_levels = 2
                for f in mesh.polygons:
                    f.use_smooth = True
            if p["solidify"]:
                obj.modifiers.new("Solidify", "SOLIDIFY").thickness = p["solidify"]
            if p["subdivide"]:
                sub = obj.modifiers.new("Subdivide", "SUBSURF")
                sub.levels = sub.render_levels = p["subdivide"]
            if p["array"]:
                mod = obj.modifiers.new("Array", "ARRAY")
                mod.count, mod.use_relative_offset, mod.use_constant_offset = p["array"][0], False, True
                ox, oy, oz = p["array"][1]
                mod.constant_offset_displace = (ox * sx, oy * sy, oz)
            bpy.context.collection.objects.link(obj)
            objs.append(obj)
            redraw()
            yield DT
    bpy.context.view_layer.update()
    loose, boxes = floating_parts(objs)
    low = [min(b[0][i] for b in boxes) for i in range(3)]
    high = [max(b[1][i] for b in boxes) for i in range(3)]
    msg = (f"Built {root.name}: {len(objs)} parts, size {[round(h - l, 2) for l, h in zip(low, high)]}, "
           f"lowest z {round(low[2], 2)}.")
    if abs(low[2]) > 0.01:
        msg += " Problem: it should rest on the floor at z 0."
    if loose:
        msg += f" Problem: floating parts: {', '.join(loose[:10])}."
    yield from finish(f"Built {root.name}")
    return msg


HANDLERS = {"design": cmd_design, "add": cmd_add, "modify": cmd_modify, "delete": cmd_delete, "list": cmd_list,
            "clear": cmd_clear, "render": cmd_render, "mode": cmd_mode, "mesh": cmd_mesh, "code": cmd_code,
            "inspect": cmd_inspect, "finish": cmd_finish}

current = None


def process():  # runs on Blender's main thread; runs one animation step per call
    global current
    if current is None:
        try: cmd, args, box = jobs.get_nowait()
        except queue.Empty: return 0.1
        current = (HANDLERS[cmd](args), box)
    gen, box = current
    try:
        wait = next(gen)
        return wait or DT
    except StopIteration as e:
        box["result"] = e.value
    except Exception as e:
        box["error"] = str(e)
        cur["on"] = False
    box["done"].set()
    current = None
    return DT


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args): pass

    def reply(self, code, body):
        data = json.dumps(body).encode()
        self.send_response(code); self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data))); self.end_headers(); self.wfile.write(data)

    def do_POST(self):
        if self.headers.get("Origin"):  # browsers add Origin; block web pages talking to us directly
            return self.reply(403, {"error": "forbidden"})
        try:
            data = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
            cmd = data.pop("command", None)
        except Exception:
            return self.reply(400, {"error": "bad request"})
        if cmd not in HANDLERS: return self.reply(400, {"error": f"unknown command {cmd}"})
        if cmd == "code" and not (TOKEN and hmac.compare_digest(self.headers.get("X-Jarvis-Token", ""), TOKEN)):
            return self.reply(403, {"error": "Code mode is off here. Ask Jarvis to open Blender so it can start it with code mode."})
        box = {"done": threading.Event()}
        jobs.put((cmd, data, box))
        if not box["done"].wait(300): return self.reply(504, {"error": "Blender took too long."})
        if "error" in box: return self.reply(400, {"error": box["error"]})
        self.reply(200, {"result": box["result"]})


def register():
    ns = bpy.app.driver_namespace
    old = ns.get("jarvis_server")
    if old: old.shutdown(); old.server_close()
    old_timer = ns.get("jarvis_timer")
    if old_timer and bpy.app.timers.is_registered(old_timer): bpy.app.timers.unregister(old_timer)
    old_draw = ns.get("jarvis_draw")
    if old_draw:
        try: bpy.types.SpaceView3D.draw_handler_remove(old_draw, 'WINDOW')
        except Exception: pass
    srv = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    bpy.app.timers.register(process, persistent=True)
    ns["jarvis_draw"] = bpy.types.SpaceView3D.draw_handler_add(draw_cursor, (), 'WINDOW', 'POST_PIXEL')
    ns["jarvis_server"], ns["jarvis_timer"] = srv, process
    print(f"Jarvis bridge listening on 127.0.0.1:{PORT}")


def unregister():
    ns = bpy.app.driver_namespace
    srv = ns.pop("jarvis_server", None)
    if srv: srv.shutdown(); srv.server_close()
    t = ns.pop("jarvis_timer", None)
    if t and bpy.app.timers.is_registered(t): bpy.app.timers.unregister(t)
    d = ns.pop("jarvis_draw", None)
    if d:
        try: bpy.types.SpaceView3D.draw_handler_remove(d, 'WINDOW')
        except Exception: pass


if __name__ == "__main__":
    register()