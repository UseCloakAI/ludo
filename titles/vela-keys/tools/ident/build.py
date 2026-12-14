"""Rebuild the shipped opening and four standalone signs. See README.md."""
import argparse
import pathlib
import subprocess
import sys
import tempfile

HERE=pathlib.Path(__file__).resolve().parent
SLATE=HERE/'slate'
MEDIA=HERE.parents[1]/'lowtide'/'media'

def ff(*args):
    subprocess.run(['ffmpeg','-y','-v','error',*args],check=True)

def build(out,reuse):
    if not reuse:
        def run(*args):
            subprocess.run(args,cwd=HERE,check=True)
        run('node','ink.mjs')
        run('node','--import','../pulse-instinct/three-loader.mjs','export.mjs',out)
        run(sys.executable,'signs.py',out)
        run('g++','-O3','-ffast-math','-march=native','-std=c++17','-fopenmp',
            'chase.cpp','-l:libembree4.so.4','-o',out/'camera')
        subprocess.run([out/'camera','1920','2',*map(str,range(165))],cwd=out,check=True)
    subprocess.run([sys.executable,HERE/'finish.py',out],cwd=HERE,check=True)
    for f in range(153):
        link=out/f'finish{f:04}.ppm'
        if not link.exists():
            link.symlink_to(out/f'{f:04}.ppm')
    ff('-framerate','30','-i',out/'finish%04d.ppm','-frames:v','283',
       '-vf','scale=in_range=full:out_range=tv:out_color_matrix=bt709,pad=1920:1080:0:134,format=yuv420p',
       '-c:v','libx264','-threads','3','-crf','17','-profile:v','high','-level:v','4.0',
       '-preset','fast','-maxrate','15M','-bufsize','20M','-video_track_timescale','15360',
       '-an',out/'opening.mp4')
    # Skip the old fading logo. Hold black to frame 300, then restore
    # the ocean lead-in up to the next independently decodable frame.
    ff('-ss','5.4','-i',SLATE/'intro.mp4','-vf','tpad=start=17:color=black',
       '-frames:v','35','-c:v','libx264','-crf','16','-level:v','4.0',
       '-video_track_timescale','15360','-an',out/'bridge.mp4')
    ff('-ss','6','-i',SLATE/'intro.mp4','-c:v','copy',out/'lockup.mp4')
    (out/'cut.txt').write_text("file opening.mp4\nfile bridge.mp4\nfile lockup.mp4\n")
    ff('-f','concat','-i',out/'cut.txt','-c','copy','-movflags','+faststart',out/'intro.mp4')
    subprocess.run([sys.executable,HERE/'score.py',out/'chase.wav'],check=True)
    ff('-i',out/'chase.wav','-i',SLATE/'intro.flac','-filter_complex','[1:a]atrim=start_sample=259200,asetpts=PTS-STARTPTS[sea];[0:a][sea]concat=n=2:v=0:a=1',
       '-sample_fmt','s16','-c:a','flac','-compression_level','8',out/'intro.flac')
    black=subprocess.check_output(['ffmpeg','-v','error','-ss','9.433333','-i',out/'intro.mp4',
        '-frames:v','17','-pix_fmt','gray','-f','rawvideo','-'])
    if len(black)!=17*1920*1080 or max(black)>4:
        raise ValueError("Unexpected flash after studio fade")
    # Preserve the ocean and menu transition.
    def checks(file,audio=False):
        fmt='s16le' if audio else 'framemd5'
        b=subprocess.check_output(['ffmpeg','-v','error','-i',file,'-f',fmt,'-'])
        if audio: return b
        return [row.rsplit(b',',1)[1] for row in b.splitlines() if not row.startswith(b'#')]
    if checks(out/'intro.mp4')[318:]!=checks(SLATE/'intro.mp4')[180:]:
        raise ValueError("Ocean frames changed")
    if checks(out/'intro.flac',True)[480000*4:]!=checks(SLATE/'intro.flac',True)[259200*4:]:
        raise ValueError("Ocean audio changed")
    for name in ['intro.mp4','intro.flac']:
        (MEDIA/name).write_bytes((out/name).read_bytes())
    print("Verified ocean frames and soundtrack.")

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument('--reuse',type=pathlib.Path,help="use previously rendered 1080p frames")
    parser.add_argument('--preview',type=pathlib.Path)
    args=parser.parse_args()
    with tempfile.TemporaryDirectory() as tmp:
        build(args.reuse.resolve() if args.reuse else pathlib.Path(tmp),bool(args.reuse))

        if args.preview:
            video=pathlib.Path(tmp)/'preview.mp4'
            ff('-i',MEDIA/'intro.mp4','-frames:v','300','-c:v','copy',video)
            ff('-i',video,'-i',MEDIA/'intro.flac','-af','atrim=end=10','-c:v','copy',
               '-c:a','aac','-b:a','256k','-movflags','+faststart',args.preview)
