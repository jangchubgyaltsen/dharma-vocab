"""给每个词估一个「难度」，写到 data/difficulty.json，入门测试和小测按它自适应出题、推断哪些词已会。

用法（只用 Python 标准库）：
    python3 tools/difficulty.py FREQ_TXT BOOKS_DIR [WORDS_JSON] [OUT_JSON]

FREQ_TXT：英文词频表，每行「词 次数」，例如 hermitdave/FrequencyWords 的 en_50k.txt
         （OpenSubtitles 2018，CC BY-SA 4.0；这里只用它算出的难度分数，不发布词频表本身）。
BOOKS_DIR：上师英文书的纯文本（/mnt/project-files/sources/khenpo-books-en/），算佛法英文里的词频：
         学佛的人常读到的词（impermanence、bodhisattva），即使日常英语少见，也不算太难。
难度思路（成人二语词汇研究的通用做法）：一个英文词在日常英语里越少见，越难主动说出来；
多词短语要整组想起来，更难；梵藏音译词、人名在日常英语里几乎不出现，最难。
答案有几种都算对时，取最容易的那种。数值大致是 logit 尺度（差 1 约等于答对几率差 e 倍），
App 里用 Rasch 模型（一参数 IRT）估学习者水平。
"""
import json, math, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
STOP = set('a an the of to and in on for with by from at as or into its his her their one s'.split())


def load_freq(path):
    cnt, total = {}, 0
    for line in open(path, encoding='utf-8'):
        p = line.split()
        if len(p) != 2:
            continue
        cnt[p[0]] = int(p[1])
        total += int(p[1])
    return {w: math.log10(c / total * 1e9) for w, c in cnt.items()}  # Zipf 尺度：常用词约 5–7，罕见词 1–3


def load_domain(d, offset=1.5):
    cnt, total = {}, 0
    for f in sorted(os.listdir(d)):
        if not f.endswith('.txt'):
            continue
        for t in re.findall(r"[a-z]+", open(os.path.join(d, f), encoding='utf-8', errors='ignore').read().lower()):
            cnt[t] = cnt.get(t, 0) + 1
            total += 1
    # 佛法书读得比日常英语少，所以减一点
    return {w: math.log10(c / total * 1e9) - offset for w, c in cnt.items() if c >= 3}


def zipf(tok, Z):
    cands = [tok]
    for suf, rep in (('ies', 'y'), ('es', ''), ('s', ''), ('ing', ''), ('ing', 'e'), ('ed', ''), ('ed', 'e'),
                     ('ness', ''), ('ence', 't'), ('ence', 'e'), ('ment', ''), ('ion', 'e'), ('ation', 'e'), ('ful', ''), ('ly', '')):
        if tok.endswith(suf) and len(tok) - len(suf) >= 3:
            cands.append(tok[:-len(suf)] + rep)
    best = max((Z.get(c, 0.0) for c in cands), default=0.0)
    if best == 0.0 and tok not in Z and len(cands) > 1:
        best = max(Z.get(c, 0.0) for c in cands[1:]) - 0.5  # 只认得词根：稍难一点
    return max(1.0, best)  # 日常英语里没有的（梵藏音译、人名）按 1 算


def answer_diff(ans, Z):
    toks = [t for t in re.split(r"[^a-z]+", ans.lower().replace("'", '')) if t]
    content = [t for t in toks if t not in STOP] or toks
    if not content:
        return 3.0
    zs = [zipf(t, Z) for t in content]
    rare = min(zs)
    # 最生僻的那个词决定大部分难度；其余每多一个词再加一点
    return 0.9 * (4.5 - rare) + 0.35 * (len(content) - 1)


def main():
    freq, books = sys.argv[1], sys.argv[2]
    wpath = sys.argv[3] if len(sys.argv) > 3 else os.path.join(HERE, '..', 'data', 'words.json')
    out = sys.argv[4] if len(sys.argv) > 4 else os.path.join(HERE, '..', 'data', 'difficulty.json')
    Z = load_freq(freq)
    for w, z in load_domain(books).items():
        if z > Z.get(w, 0):
            Z[w] = z
    words = [w for w in json.load(open(wpath, encoding='utf-8'))['words'] if w.get('kind') != 'phrase']
    n = max(1, len(words))
    words.sort(key=lambda w: w.get('rank') or 9999)
    res = {}
    for i, w in enumerate(words):
        d = min(answer_diff(a, Z) for a in [w['en']] + (w.get('alt') or []))
        d += 0.5 * i / n  # 词表靠后的（后加的）稍不常用
        res[w['id']] = round(d, 2)
    json.dump({'about': 'difficulty per word (logit-ish); see tools/difficulty.py', 'b': res},
              open(out, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    vals = sorted(res.values())
    print(len(vals), 'words; min %.2f median %.2f max %.2f' % (vals[0], vals[len(vals) // 2], vals[-1]))


if __name__ == '__main__':
    main()
