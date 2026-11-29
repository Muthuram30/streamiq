"""Render the original sample and measure each encoded segment against its source."""
import json
import re
import subprocess
import tempfile
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent
MEDIA = ROOT / 'media'
W, H, FPS = 640, 360, 24
LENGTH, COUNT = 4, 6

def ffmpeg(*args):
    return subprocess.run(['ffmpeg', '-hide_banner', '-y', '-threads', '2', *map(str, args)],
                          check=True, capture_output=True).stderr.decode()

def render(path):
    proc = subprocess.Popen(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24',
                             '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-', '-c:v', 'ffv1', str(path)],
                            stdin=subprocess.PIPE)
    x, y = np.meshgrid(np.linspace(0, 1, W), np.linspace(0, 1, H))
    rng = np.random.default_rng(41)
    stars = rng.random((130, 3))
    for f in range(FPS * LENGTH * COUNT):
        t = f / FPS
        sun_x = 0.70 - 0.004 * t
        glow = np.exp(-((x-sun_x)**2*7 + (y-.54)**2*15))
        rgb = np.stack([10+155*glow, 17+49*glow, 44+33*glow], axis=-1)
        cloud = np.maximum(0, np.sin(x*14 + t*.14 + np.sin(y*65)*.7) * np.sin(y*49+x*9) - .29)
        rgb += (cloud*glow*31)[..., None] * [1.2, .46, .52]
        sun = ((x-sun_x)*1.78)**2 + (y-.45)**2 < .059**2
        rgb[sun] = [255, 166, 113]
        for sx, sy, strength in stars:
            ix, iy = int((sx+t*.001)%1*W), int(sy*.33*H)
            rgb[iy, ix] += 100*strength*(.8+.2*np.sin(t*2+sx*80))
        for i, col in enumerate([[82,49,77],[64,44,74],[47,39,67],[34,35,57],[23,29,47]]):
            px = x + t*.002*(i+1)
            base = .49+i*.049 + np.sin(px*(11+i*2)+i*8)*(.04+i*.006)
            base += np.sin(px*(31+i*7)+i*2)*.024 + np.sin(px*(95+i*11))*.007
            ridge = (y>base) & (y<.78)
            tint = (np.sin(px*77+y*135)*2.6 + np.sin(px*31-y*104)*3) * (i+1)/5
            rgb[ridge] = (np.array(col)+tint[..., None])[ridge]
        water = y >= .77
        ripples = np.sin(185*np.log1p((y-.766).clip(0)*12) + x*10 + t*(2+1.6*np.sin(t*.35)))
        reflect = np.exp(-((x-sun_x)*5.2)**2) * (.6 + .4*np.sin(x*36+y*161+t*2))
        shimmer = np.maximum(0,ripples)*reflect*(1-(y-.77)*2.8)
        rgb[water] = (np.array([14,23,42])+shimmer[...,None]*[123,66,48])[water]
        bank = y > .92+.055*np.sin(x*8+t*.12)+.018*np.sin(x*31+t*.4)
        rgb[bank] = [10,16,30]
        proc.stdin.write(np.clip(rgb,0,255).astype('uint8').tobytes())
    proc.stdin.close()
    if proc.wait():
        raise RuntimeError('Reference render failed')

def encode(source):
    variants = [
        ('hls', 'low', 256, '90k', 0), ('hls', 'mid', 426, '195k', 0), ('hls', 'high', 640, '350k', 0),
        ('iq', 'low', 256, '70k', 30), ('iq', 'mid', 426, '155k', 26), ('iq', 'high', 640, '305k', 23),
    ]
    result = {}
    for mode, level, width, rate, crf in variants:
        name = f'{mode}-{level}'
        rate_options = ['-b:v', rate] if not crf else ['-crf', crf]
        ffmpeg('-i', source, '-vf', f'scale={width}:-2', '-an', '-c:v','libx264','-preset','fast',
               '-profile:v','high','-level:v','3.0','-pix_fmt','yuv420p','-g',FPS*LENGTH,
               '-keyint_min',FPS*LENGTH,'-sc_threshold',0,*rate_options,'-maxrate',rate,'-bufsize',rate,
               '-f','hls','-hls_time',LENGTH,'-hls_playlist_type','vod','-hls_segment_type','fmp4',
               '-hls_fmp4_init_filename',f'{name}-init.mp4','-hls_segment_filename',MEDIA/f'{name}-%d.m4s',
               MEDIA/f'{name}.m3u8')
        init = (MEDIA/f'{name}-init.mp4').read_bytes()
        avcc = init.index(b'avcC')
        codec = init[avcc+5:avcc+8].hex().upper()
        samples = []
        for segment in range(COUNT):
            data = (MEDIA/f'{name}-{segment}.m4s').read_bytes()
            joined = source.parent/'segment.mp4'
            joined.write_bytes(init+data)
            log = ffmpeg('-i', joined, '-ss',segment*LENGTH,'-i',source,'-t',LENGTH,
                         '-lavfi','[0:v]scale=640:360,setpts=PTS-STARTPTS[a];[1:v]setpts=PTS-STARTPTS[b];[a][b]ssim',
                         '-f','null','-')
            match = re.search(r'All:([0-9.]+)', log)
            samples.append({'bytes':len(data), 'quality':round(float(match[1])*100,4)})
        result.setdefault(mode, []).append({'name':name,'codec':codec,'rate':int(rate[:-1]),
                'initBytes':len(init),'height':round(width*H/W/2)*2,'segments':samples})
    (MEDIA/'benchmark.json').write_text(json.dumps(result))
    lines = ['#EXTM3U', '#EXT-X-VERSION:7']
    for rendition in result['hls']:
        lines += [f'#EXT-X-STREAM-INF:BANDWIDTH={rendition["rate"]*1000},CODECS="avc1.{rendition["codec"]}"',
                  rendition['name']+'.m3u8']
    (MEDIA/'baseline.m3u8').write_text('\n'.join(lines)+'\n')
    ffmpeg('-i',source,'-ss','2','-frames:v','1','-q:v',2,MEDIA/'poster.jpg')
    ffmpeg('-i',source,'-an','-c:v','libx264','-preset','fast','-crf',26,'-pix_fmt','yuv420p',
           '-movflags','faststart',MEDIA/'sample.mp4')
    ffmpeg('-i',MEDIA/'sample.mp4','-vf','fps=2:start_time=0,scale=160:90,tile=8x6',
           '-frames:v',1,'-q:v',3,'-update',1,MEDIA/'seek-preview.jpg')

with tempfile.TemporaryDirectory() as tmp:
    reference = Path(tmp)/'reference.mkv'
    render(reference)
    encode(reference)
