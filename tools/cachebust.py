# -*- coding: utf-8 -*-
"""给页面里所有本地资源加版本号，彻底绕开浏览器缓存。"""
import io
import os
import re
import time

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VER = time.strftime("%Y%m%d%H%M")


def patch_index():
    p = os.path.join(BASE, "index.html")
    s = io.open(p, encoding="utf-8").read()
    s = re.sub(r'src="\./src/main\.js(\?[^"]*)?"', f'src="./src/main.js?v={VER}"', s)
    s = re.sub(r'href="\./styles/app\.css(\?[^"]*)?"', f'href="./styles/app.css?v={VER}"', s)
    io.open(p, "w", encoding="utf-8").write(s)
    print("index.html ->", VER)


patch_index()
