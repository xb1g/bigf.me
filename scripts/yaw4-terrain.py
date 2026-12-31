"""Build public/yaw4/{near,far}.bin and trail.json for the 3D climb at /yaw4.

usage: yaw4-terrain.py <dir with z14 tiles> <dir with z11 tiles> <built phone map html>
Tiles are the public Terrarium set (s3.amazonaws.com/elevation-tiles-prod/terrarium/z/x/y.png), named x_y.png.
Heights are uint16 decimetres, row by row from the north-west corner. Positions are metres east and south of 18.5 N, 99.27 E.
"""
import array, json, math, subprocess, sys
near_dir, far_dir, page = sys.argv[1:4]
KX = math.cos(math.radians(18.5)) * 111195
def metres(z, x, y):
    lon = x / 2**z * 360 - 180
    lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / 2**z))))
    return (lon - 99.27) * KX, -(lat - 18.5) * 111195
def grid(folder, z, x0, y0, nx, ny, step):
    w, h = nx * 256, ny * 256
    raw = subprocess.run(['magick', 'montage', *[f'{folder}/{x0+x}_{y0+y}.png' for y in range(ny) for x in range(nx)],
                          '-tile', f'{nx}x{ny}', '-geometry', '+0+0', '-depth', '8', 'rgb:-'], check=True, capture_output=True).stdout
    assert len(raw) == w * h * 3
    g = [raw[i] * 256 + raw[i + 1] + raw[i + 2] / 256 - 32768 for i in range(0, len(raw), 3)]
    out = array.array('H')
    for j in range(0, h, step):
        for i in range(0, w, step):
            out.append(max(0, round(10 * sum(g[(j + b) * w + i + a] for a in range(step) for b in range(step)) / step**2)))
    a, b = metres(z, x0 + step / 512, y0 + step / 512), metres(z, x0 + nx - step / 512, y0 + ny - step / 512)
    return out, dict(w=w // step, h=h // step, x0=round(a[0], 1), z0=round(a[1], 1), x1=round(b[0], 1), z1=round(b[1], 1))
near, nm = grid(near_dir, 14, 12709, 7334, 3, 2, 2)
far, fm = grid(far_dir, 11, 1587, 915, 5, 4, 4)
for name, g in (('near', near), ('far', far)):
    if sys.byteorder == 'big': g.byteswap()
    open(f'public/yaw4/{name}.bin', 'wb').write(g.tobytes())
s = open(page).read(); A = json.JSONDecoder().raw_decode(s[s.index('const A=') + 8:])[0]
json.dump(dict(near=nm, far=fm, trail=[[round(p[0], 6), round(p[1], 6)] for p in A['r']], zones=A['z']), open('public/yaw4/trail.json', 'w'), separators=(',', ':'))
print(nm, fm, max(near) / 10, max(far) / 10)
