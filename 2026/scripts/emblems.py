"""Renders the Ink Wrapped emblems and its logo with Cycles. Usage: blender -b -P emblems.py -- OUT_DIR [size] [samples] [names...]"""
import math, os, random, sys
import bpy, bmesh
from mathutils import Vector

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
OUT = ARGS[0]; SIZE = int(ARGS[1]) if len(ARGS) > 1 else 600; SAMPLES = int(ARGS[2]) if len(ARGS) > 2 else 64
ONLY = ARGS[3:]
TAU = math.tau

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    p = bpy.context.preferences.addons['cycles'].preferences
    p.compute_device_type = 'OPTIX'; p.get_devices()
    for d in p.devices: d.use = d.type == 'OPTIX'
    s.cycles.device = 'GPU'; s.cycles.samples = SAMPLES; s.cycles.use_denoising = True; s.cycles.denoiser = 'OPTIX'
    s.cycles.max_bounces = 16; s.cycles.transmission_bounces = 12; s.cycles.caustics_refractive = False; s.cycles.caustics_reflective = False
    s.render.film_transparent = True; s.cycles.film_transparent_glass = False
    s.render.resolution_x = s.render.resolution_y = SIZE
    s.render.image_settings.file_format = 'PNG'; s.render.image_settings.color_mode = 'RGBA'
    s.view_settings.view_transform = 'Standard'; s.view_settings.look = 'None'
    w = bpy.data.worlds.new('w'); s.world = w; w.use_nodes = True
    n, l = w.node_tree.nodes, w.node_tree.links
    bg = n['Background']; tc = n.new('ShaderNodeTexCoord'); sep = n.new('ShaderNodeSeparateXYZ'); ramp = n.new('ShaderNodeValToRGB'); m = n.new('ShaderNodeMapRange')
    l.new(tc.outputs['Generated'], sep.inputs[0]); l.new(sep.outputs['Z'], m.inputs['Value']); m.inputs['From Min'].default_value = -1
    l.new(m.outputs[0], ramp.inputs[0]); l.new(ramp.outputs[0], bg.inputs[0])
    e = ramp.color_ramp.elements; e[0].position = .0; e[0].color = (.3, .25, .45, 1); e[1].position = 1.; e[1].color = (.97, .95, 1., 1)
    bg.inputs[1].default_value = .36
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); s.collection.objects.link(cam); s.camera = cam
    cam.data.lens = 85; cam.location = (0, -13.6, 3.2); look(cam, (0, 0, 0))
    area((-5, -4, 7.5), 3.4, 900, (1, .97, .94)); area((6, -2, 1), 6, 90, (.8, .7, 1)); area((0, 6, 4), 6, 300, (.8, .6, 1))

def look(o, t): o.rotation_euler = (Vector(t) - o.location).to_track_quat('-Z', 'Y').to_euler()
def area(loc, size, power, color):
    d = bpy.data.lights.new('a', 'AREA'); d.size = size; d.energy = power; d.color = color
    o = bpy.data.objects.new('a', d); bpy.context.collection.objects.link(o); o.location = loc; look(o, (0, 0, 0))

def mat(name, color, metallic=0., rough=.8, coat=0., glass=0., film=0., emit=0.):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    def put(k, v):
        if k in b.inputs: b.inputs[k].default_value = v
    put('Base Color', (*color, 1)); put('Metallic', metallic); put('Roughness', rough); put('Coat Weight', coat); put('Coat Roughness', .03)
    put('Transmission Weight', glass); put('IOR', 1.45); put('Thin Film Thickness', film); put('Thin Film IOR', 1.6)
    if emit: put('Emission Color', (*color, 1)); put('Emission Strength', emit)
    return m
def mats():
    return dict(
        violet=mat('violet', (.27, .105, .95)), chrome=mat('chrome', (.66, .53, 1.), .0, .62),
        black=mat('black', (.012, .007, .026)), lilac=mat('lilac', (.80, .72, 1.)), white=mat('white', (.9, .89, .93)),
        glass=mat('glass', (.72, .56, 1.), 0, .55, 0, glass=.45), green=mat('green', (.036, .73, .27)))

def done(o, m, smooth=True, bevel=0, sub=0):
    o.data.materials.clear(); o.data.materials.append(m)
    if bevel: b = o.modifiers.new('b', 'BEVEL'); b.width = bevel; b.segments = 8; b.limit_method = 'ANGLE'
    if sub: q = o.modifiers.new('s', 'SUBSURF'); q.levels = q.render_levels = sub
    if smooth:
        for p in o.data.polygons: p.use_smooth = True
    return o
def ball(p, r, m): bpy.ops.mesh.primitive_uv_sphere_add(segments=96, ring_count=48, radius=r, location=p); return done(bpy.context.object, m)
def torus(p, R, r, m, rot=(0, 0, 0)): bpy.ops.mesh.primitive_torus_add(location=p, rotation=rot, major_radius=R, minor_radius=r, major_segments=160, minor_segments=48); return done(bpy.context.object, m)
def cyl(p, r, h, m, rot=(0, 0, 0), bevel=.06): bpy.ops.mesh.primitive_cylinder_add(vertices=128, radius=r, depth=h, location=p, rotation=rot); return done(bpy.context.object, m, bevel=bevel)
def box(p, s, m, rot=(0, 0, 0), bevel=.12): bpy.ops.mesh.primitive_cube_add(size=1, location=p, rotation=rot); o = bpy.context.object; o.scale = s; bpy.ops.object.transform_apply(location=False, rotation=False); return done(o, m, bevel=bevel)
def tube(points, r, m, cyclic=False):
    c = bpy.data.curves.new('t', 'CURVE'); c.dimensions = '3D'; c.bevel_depth = r; c.bevel_resolution = 14; c.use_fill_caps = True
    s = c.splines.new('NURBS' if not cyclic else 'NURBS'); s.points.add(len(points) - 1)
    for a, p in zip(s.points, points): a.co = (*p, 1)
    s.use_cyclic_u = cyclic; s.use_endpoint_u = not cyclic; s.order_u = 4; c.resolution_u = 12
    o = bpy.data.objects.new('t', c); bpy.context.collection.objects.link(o); o.data.materials.append(m); return o
def solid(outline, depth, m, rot=(math.pi / 2, 0, 0), bevel=.1, loc=(0, 0, 0), holes=()):
    c = bpy.data.curves.new('x', 'CURVE'); c.dimensions = '2D'; c.fill_mode = 'BOTH'; c.extrude = depth / 2; c.bevel_depth = bevel; c.bevel_resolution = 10; c.offset = -bevel
    for ring in (outline, *holes):
        s = c.splines.new('POLY'); s.points.add(len(ring) - 1); s.use_cyclic_u = True
        for a, p in zip(s.points, ring): a.co = (p[0], p[1], 0, 1)
    o = bpy.data.objects.new('x', c); bpy.context.collection.objects.link(o); o.rotation_euler = rot; o.location = loc; o.data.materials.append(m); return o
def lathe(profile, m, loc=(0, 0, 0), rot=(0, 0, 0), n=160):
    v, f = [], []
    for r, z in profile: v += [(r * math.cos(TAU * i / n), r * math.sin(TAU * i / n), z) for i in range(n)]
    for j in range(len(profile) - 1): f += [(j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i) for i in range(n)]
    me = bpy.data.meshes.new('l'); me.from_pydata(v, [], f); o = bpy.data.objects.new('l', me); bpy.context.collection.objects.link(o); o.location = loc; o.rotation_euler = rot
    return done(o, m)
def dropshape(r, m, loc, rot=(0, 0, 0), tall=1.55):
    pts = []
    for i in range(81):
        t = math.pi * i / 80; pts.append((max(1e-4, r * math.sin(t) * (math.sin(t / 2) ** 1.35)), r * tall * math.cos(t)))
    return lathe(pts, m, loc, rot)
def arc(R, a, b, n=40): return [(R * math.cos(a + (b - a) * i / n), R * math.sin(a + (b - a) * i / n)) for i in range(n + 1)]

def logo(m):
    """The Ink mark: a ring whose left side holds the rounded bars cut out of the solid."""
    k = 1 / 200 * 2.1
    def cap(cx, cy, r, a, b): return [(cx + r * math.cos(x), cy + r * math.sin(x)) for x in [a + (b - a) * i / 20 for i in range(21)]]
    P = math.pi
    out = [(200 + 200 * math.cos(x), 200 + 200 * math.sin(x)) for x in [TAU * i / 200 for i in range(200)]]
    # Cut-out, in the coordinates of the 400 px mark.
    hole = []
    hole += cap(204, 49.5, 24.5, -P / 2, P / 2) + cap(177, 100, 25, 3 * P / 2, P / 2) + cap(288, 150, 25, -P / 2, P / 2) + cap(118, 200, 25, 3 * P / 2, P / 2)
    hole += cap(204, 250, 25, -P / 2, P / 2) + cap(177, 300, 25, 3 * P / 2, P / 2) + cap(204, 350, 25, -P / 2, P / 2)
    hole += [(200 + 175 * math.cos(x), 200 + 175 * math.sin(x)) for x in [P / 2 + P * i / 100 for i in range(101)]]
    f = lambda q: [((x - 200) * k, (200 - y) * k) for x, y in q]
    return solid(f(out), .42, m, holes=[f(hole)], bevel=.075)

def mark(M):
    o = logo(M['chrome']); o.rotation_euler = (math.pi / 2, 0, -.42)
    for p, r, m in (((-2.35, -.6, 1.5), .26, 'violet'), ((2.3, .3, -1.35), .36, 'violet'), ((2.2, -.9, 1.75), .16, 'lilac'), ((-1.95, -.8, -1.75), .15, 'lilac')): ball(p, r, M[m])
def drop(M):
    dropshape(1.35, M['violet'], (0, 0, .45))
    for R, r in ((1.15, .1), (1.75, .075), (2.3, .045)): torus((0, 0, -1.75), R, r, M['chrome'])
def chain(M):
    def link(c, rot, m):
        pts = [(.62 + .72 * math.cos(a), .72 * math.sin(a)) for a in [-math.pi / 2 + math.pi * i / 12 for i in range(13)]] + [(-.62 + .72 * math.cos(a), .72 * math.sin(a)) for a in [math.pi / 2 + math.pi * i / 12 for i in range(13)]]
        o = tube([(x, 0, y) for x, y in pts], .26, M[m], True); o.location = c; o.rotation_euler = rot
    link((-1.55, 0, 1.05), (.5, .6, 0), 'violet'); link((0, 0, 0), (-1.05, .6, 0), 'chrome'); link((1.55, 0, -1.05), (.5, .6, 0), 'violet'); bpy.context.scene.camera.data.lens = 72
def sun(M):
    ball((0, 0, 0), 1.12, M['white'])
    for i in range(12):
        a = TAU * i / 12; R = 1.78 if i % 2 else 1.95; h = .5 if i % 2 else .95
        x, z = math.cos(a), math.sin(a); d = Vector((x, 0, z))
        tube([tuple(d * (R - h / 2)), tuple(d * R), tuple(d * (R + h / 2)), tuple(d * (R + h / 2 + .01))], .19, M['violet' if i % 2 else 'chrome'])
        ball(tuple(d * (R - h / 2)), .19, M['violet' if i % 2 else 'chrome']); ball(tuple(d * (R + h / 2)), .19, M['violet' if i % 2 else 'chrome'])
def trader(M):
    for i, (x, z, h, m, w) in enumerate(((-1.75, -.9, 1.2, 'violet', .5), (-.85, -.45, 1.7, 'chrome', .5), (.05, -.75, 1.1, 'white', .5), (.95, .15, 1.9, 'violet', .6), (1.85, .95, 2.1, 'chrome', .5))):
        box((x, 0, z), (.62, .62, h), M[m], (0, 0, .5), .14); cyl((x, 0, z + .1), .065, h + w * 2, M['white'], bevel=.03)
def voyager(M):
    ball((0, 0, 0), 1.3, M['violet'])
    for R, r, m in ((2.0, .1, 'chrome'), (2.32, .05, 'white')): torus((0, 0, 0), R, r, M[m], (.28, -.38, 0))
    ball((2.15, -.5, 1.35), .24, M['lilac']); ball((-1.75, -.9, -1.45), .34, M['green'])
def collector(M):
    v, f = [], []; n = 8
    def ring(r, z, o=0): v.extend([(r * math.cos(TAU * (i + o) / n), r * math.sin(TAU * (i + o) / n), z) for i in range(n)])
    ring(1.05, 1.05); ring(1.62, .72, .5); ring(1.9, .25); v.append((0, 0, -2.0)); tip = len(v) - 1
    f.append(tuple(range(n)))
    for i in range(n):
        j = (i + 1) % n
        f += [(i, n + i, j), (n + i, n + j, j), (n + i, 2 * n + j, n + j) if False else (n + i, 2 * n + i, 2 * n + j), (n + i, 2 * n + j, n + j), (2 * n + i, tip, 2 * n + j)]
    f = [tuple(q) for q in f]
    me = bpy.data.meshes.new('g'); me.from_pydata(v, [], f); bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me)
    o = bpy.data.objects.new('g', me); bpy.context.collection.objects.link(o); done(o, M['glass'], False, .035); o.rotation_euler = (.28, .16, .3); o.scale = (1.1,) * 3
    ball((0, 0, .1), .5, mat('core', (.28, .06, 1.), 0, .3, emit=2.2))
    for p, r in (((2.15, 0, 1.5), .17), ((-2.2, -.3, .95), .12), ((1.75, -.3, -1.45), .13)): ball(p, r, M['chrome'])
def grower(M):
    for i, (x, n, m) in enumerate(((-1.55, 2, 'violet'), (0, 4, 'chrome'), (1.55, 6, 'violet'))):
        for k in range(n): cyl((x + .05 * math.sin(k * 2.1), 0, -1.9 + k * .42), .68, .34, M[m if k % 2 else 'lilac' if m == 'violet' else m], bevel=.1)
    tube([(0, 0, -.6), (0, 0, .5), (.04, 0, 1.0), (.0, 0, 1.35)], .075, M['green'])
    for s in (1, -1):
        d = dropshape(.5, M['green'], (.55 * s, 0, 1.62), (0, (-2.25 if s > 0 else 2.25), 0)); d.scale = (1, .45, 1)
def builder(M):
    for p, m in (((0, 0, 0), 'violet'), ((1.12, 0, 0), 'white'), ((0, -1.12, 0), 'chrome'), ((0, 0, 1.12), 'chrome'), ((1.12, -1.12, 0), 'violet'), ((0, 0, -1.12), 'white'), ((1.12, 0, -1.12), 'violet'), ((0, -1.12, -1.12), 'lilac'), ((1.12, -1.12, -1.12), 'chrome'), ((1.5, -1.4, 1.75), 'green')):
        o = box((p[0] - .56, p[1] + .56, p[2] - .1), (1.04,) * 3, M[m], bevel=.15)
    e = bpy.data.objects.new('e', None); bpy.context.collection.objects.link(e)
    for o in bpy.context.collection.objects:
        if o.type == 'MESH': o.parent = e
    e.rotation_euler = (.28, 0, .72)
def moon(M):
    n = 60; c = bpy.data.curves.new('m', 'CURVE'); c.dimensions = '3D'; c.bevel_depth = 1; c.bevel_resolution = 24; c.use_fill_caps = True
    q = c.splines.new('NURBS'); q.points.add(n); q.use_endpoint_u = True; q.order_u = 4; c.resolution_u = 6
    for i, a in enumerate(q.points):
        t = i / n; w = .80 + (TAU - 1.6) * t; a.co = (1.45 * math.cos(w), 0, 1.45 * math.sin(w), 1); a.radius = .74 * max(.02, math.sin(math.pi * t)) ** .8
    o = bpy.data.objects.new('m', c); bpy.context.collection.objects.link(o); c.materials.append(M['chrome']); o.rotation_euler = (0, -.38, -.3)
    for p, s, m in (((.75, -.2, .7), .62, 'green'), ((1.75, 0, -.25), .36, 'violet'), ((.35, -.3, -.5), .26, 'lilac')): star(p, s, M[m])
def star(p, s, m, k=.32, rot=0.):
    q = []
    for i in range(8): a = TAU * i / 8 + math.pi / 2 + rot; q.append((Vector((math.cos(a), math.sin(a))) * (s if i % 2 == 0 else s * k))[:])
    return solid(q, s * .35, m, (math.pi / 2, 0, -.3), s * .07, p)
def explorer(M):
    torus((0, 0, 0), 2.0, .2, M['violet'], (math.pi / 2, 0, -.35)); n = star((0, 0, 0), 1.75, M['chrome'], .24); n.rotation_euler = (math.pi / 2, -.5, -.35)
    ball((0, -.3, 0), .26, M['green'])
    for i in range(4): a = TAU * i / 4; ball((2.0 * math.cos(a) * math.cos(.35), -2 * math.cos(a) * math.sin(.35) * -1 if False else -2 * math.cos(a) * math.sin(.35), 2.0 * math.sin(a)), .3, M['lilac'])
def magnet(M):
    P = [(-1.25, 0, 1.5), (-1.25, 0, .9), (-1.25, 0, 0)] + [(1.25 * math.cos(a), 0, 1.25 * math.sin(a) - .1) for a in [math.pi + math.pi * i / 14 for i in range(1, 14)]] + [(1.25, 0, 0), (1.25, 0, .9), (1.25, 0, 1.5)]
    e = bpy.data.objects.new('e', None); bpy.context.collection.objects.link(e)
    tube(P, .47, M['violet'])
    for s in (-1, 1): cyl((1.25 * s, 0, 1.5), .5, .62, M['white'], bevel=.12)
    random.seed(5)
    for i in range(9): ball((random.uniform(-1.6, 1.6), random.uniform(-.4, .4), 2.12 + random.uniform(0, .75)), random.uniform(.11, .26), M[('chrome', 'lilac', 'green')[i % 3]])
    for o in list(bpy.context.collection.objects):
        if o.type in ('MESH', 'CURVE'): o.parent = e
    e.rotation_euler = (0, .42, .25); e.location = (-.1, 0, -.5); e.scale = (.92,) * 3

def bez(p0, p1, p2, n=40): return [((1 - t) ** 2 * p0[0] + 2 * t * (1 - t) * p1[0] + t * t * p2[0], (1 - t) ** 2 * p0[1] + 2 * t * (1 - t) * p1[1] + t * t * p2[1]) for t in [i / n for i in range(n + 1)]]
def trail(p0, p1, p2, w0, w1, m, depth=.3, y=.1):
    """A run of ink in the XZ plane along a curve, widening from w0 to w1 and ending round."""
    c = bez(p0, p1, p2); L, R = [], []
    for i, (x, z) in enumerate(c):
        a, b = c[max(0, i - 1)], c[min(len(c) - 1, i + 1)]; dx, dz = b[0] - a[0], b[1] - a[1]; k = math.hypot(dx, dz)
        h = (w0 + (w1 - w0) * i / (len(c) - 1)) / 2; L.append((x - dz / k * h, z + dx / k * h)); R.append((x + dz / k * h, z - dx / k * h))
    (ax, az), (bx, bz) = c[-2], c[-1]; f = math.atan2(bz - az, bx - ax); d = (math.atan2(L[-1][1] - bz, L[-1][0] - bx) - f + math.pi) % TAU - math.pi
    tip = [(bx + w1 / 2 * math.cos(f + d * (1 - 2 * i / 24)), bz + w1 / 2 * math.sin(f + d * (1 - 2 * i / 24))) for i in range(1, 24)]
    return solid(L + tip + R[::-1], depth, m, bevel=.075, loc=(0, y, 0))
def fuse(m, voxel=.017, smooth=110):
    """Melts every part of the scene into one body of liquid."""
    obs = [o for o in bpy.context.collection.objects if o.type in ('MESH', 'CURVE')]
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs: o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]; bpy.ops.object.convert(target='MESH'); bpy.ops.object.join(); o = bpy.context.object
    r = o.modifiers.new('r', 'REMESH'); r.mode = 'VOXEL'; r.voxel_size = voxel; r.use_smooth_shade = True
    q = o.modifiers.new('q', 'SMOOTH'); q.factor = .9; q.iterations = smooth
    o.data.materials.clear(); o.data.materials.append(m); return o
def bow(M):
    """The Ink Wrapped logo: two drops of ink tied into a gift bow, still running."""
    m = mat('ink', (.17, .04, .88), 0, .24, 1.)
    for side in (1, -1):
        # A loop is a drop on its side, its tip in the knot.
        o = dropshape(1.04, m, (0, 0, 0), tall=2.3 / 2.08); o.scale = (1, .68, 1); o.rotation_euler = (0, -side * (math.pi / 2 - .22), 0)
        o.location = (side * (.16 + math.cos(.22) * 1.15), 0, .55 + math.sin(.22) * 1.15)
    ball((0, -.04, .56), .47, m).scale = (.95, 1, 1.08)
    trail((-.1, .3), (-.95, -.42), (-1.56, -1.66), .5, .86, m); trail((.1, .3), (.86, -.34), (1.26, -1.16), .5, .8, m)
    dropshape(.25, m, (1.38, .1, -2.02), tall=1.5).scale = (1, .8, 1)
    fuse(m).delta_location = (0, 0, .34); area((0, -5, 9), 9, 420, (1, .96, 1))

ALL = dict(logo=bow, mark=mark, drop=drop, chain=chain, sun=sun, trader=trader, voyager=voyager, collector=collector, grower=grower, builder=builder, moon=moon, explorer=explorer, magnet=magnet)
for name, make in ALL.items():
    if ONLY and name not in ONLY: continue
    reset(); make(mats()); bpy.context.scene.render.filepath = os.path.join(OUT, name + '.png'); bpy.ops.render.render(write_still=True)
