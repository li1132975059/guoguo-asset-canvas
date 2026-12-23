import json, re
assets = json.load(open('/home/hatch/workspace/goals/goal-2/files/assets-双材料.json'))
st = {"state": assets, "pos": {}, "collapsed": [], "mode": "bucket",
      "scale": 0.6, "panX": 24, "panY": 14, "boundMove": True}
st["state"]["assets"][0]["bucket"] = "黄金类"
dump = {"guoguo-canvas-v76:default": json.dumps(st, ensure_ascii=False)}
html = open('tests/e2e.html').read()
old = 'window.__FILE_STATE__||""'
assert old in html, "mock placeholder not found"
html = html.replace(old, json.dumps(json.dumps(dump, ensure_ascii=False)))
html = re.sub(r'var ok=window\.__GUOGUO_BRIDGE__\.importText\(.*?\);\n', 'var ok=true;\n', html, flags=re.S)
open('tests/e2e-restore.html', 'w').write(html)
print("restore page ok")
