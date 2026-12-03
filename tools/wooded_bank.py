"""Prepare the scanned ground material before running lake_basin.py.

Usage: python3 tools/wooded_bank.py aerial_grass_diff.jpg aerial_grass_nor_gl.jpg src/实景
Historical invocations with the earlier photographic inputs are also accepted.
Terrain heights, habitat and shoreline are produced exclusively by lake_basin.
"""
import base64
import io
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image


def main():
    args=list(map(Path,sys.argv[1:]))
    if len(args) not in (3,5,6):
        raise SystemExit(__doc__)
    diffuse,normal,dest=args[-3:]
    def pixels(file):
        return np.asarray(Image.open(file).convert('RGB').resize((1280,1280)),dtype=np.float32)
    grass=pixels(diffuse);n=pixels(normal)/127.5-1
    lit=np.uint8(np.clip(grass*(.96-.19*n[:,:,0]+.22*n[:,:,1])[:,:,None],0,255))
    buffer=io.BytesIO();Image.fromarray(lit).save(buffer,'WEBP',quality=95,method=5)
    path=dest/'林岬地表.js'
    bank=json.loads(path.read_text().split('=',1)[1].strip().rstrip(';')) if path.exists() else {}
    bank['groundScan']='data:image/webp;base64,'+base64.b64encode(buffer.getvalue()).decode()
    path.write_text('WangyuanAssets.woodBank='+json.dumps(bank,separators=(',',':'))+';\n')


if __name__=='__main__':
    main()
