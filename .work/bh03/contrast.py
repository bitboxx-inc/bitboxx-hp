# 文字と地のコントラスト比 (WCAG 2.x)。ink の透明度は白/柔らかい面の上で合成した色で計算する。
# python3 -I .work/bh03/contrast.py
def lin(c):
    c /= 255
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
def L(rgb):
    r, g, b = (lin(v) for v in rgb)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
def ratio(a, b):
    la, lb = sorted((L(a), L(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)
def over(fg, a, bg):
    return tuple(round(f * a + g * (1 - a)) for f, g in zip(fg, bg))
INK, WHITE, PAPER, SAKURA = (17, 16, 20), (255, 255, 255), (246, 246, 244), (255, 38, 48)
rows = [('ink 本文・見出し', 1.0)] + [(f'ink/{int(a*100)}', a) for a in (0.85, 0.75, 0.70, 0.65, 0.60, 0.55, 0.50, 0.45)]
print(f"{'色':<18}{'白 #FFFFFF':>12}{'面 #F6F6F4':>12}  判定 (白, 本文 4.5 / 大きな文字 3.0)")
for name, a in rows:
    w, p = ratio(over(INK, a, WHITE), WHITE), ratio(over(INK, a, PAPER), PAPER)
    j = 'AA' if w >= 4.5 else ('AA 大' if w >= 3 else '不可')
    print(f"{name:<18}{w:>12.2f}{p:>12.2f}  {j}")
w = ratio(SAKURA, WHITE)
print(f"{'sakura #FF2630':<18}{w:>12.2f}{ratio(SAKURA, PAPER):>12.2f}  {'AA 大' if w >= 3 else '不可'} (本文には使わない)")
