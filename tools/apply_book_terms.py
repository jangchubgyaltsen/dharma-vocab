"""按上师英文书的译法改词表（就地改 data/words.json）。
1) tools/book_terms.tsv 里列出的词换成书中的说法，原说法移到 alt 首位；
2) 其余带变音符号的词（如 saṃsāra）改用书里的拼法（书里不用变音符号），原拼法放进 alt。
build_words.py 生成 words.json 后也会调用这里。"""
import csv, json, os, re, sys, unicodedata
HERE = os.path.dirname(os.path.abspath(__file__))

def strip(s):
    return ''.join(c for c in unicodedata.normalize('NFD', s) if unicodedata.category(c) != 'Mn')

def sh(s):
    s = s.replace('ś', 'sh').replace('Ś', 'Sh').replace('ṣ', 'sh').replace('Ṣ', 'Sh').replace('ṛ', 'ri').replace('ṃ', 'm')
    return strip(s)

def load_terms():
    rows = {}
    with open(os.path.join(HERE, 'book_terms.tsv'), encoding='utf-8') as f:
        for line in f:
            if not line.strip() or line.startswith('#'):
                continue
            p = line.rstrip('\n').split('\t')
            rows[p[0]] = {'en': p[1], 'say': p[2], 'ipa': p[3], 'tts': p[4] not in ('0', 'false')}
    return rows

def load_counts():
    p = os.path.join(HERE, 'book_spellings.json')
    return json.load(open(p, encoding='utf-8')) if os.path.exists(p) else {}

SOD_ZH = {'Step by Step to the Summit': '大圆满前行广释', 'A Journey to the West': '西游回忆录', 'Original Vows of Ksitigarbha Bodhisattva Sutra': '地藏经讲解',
    'Illuminating the Classic of Filial Piety with Buddhist Wisdom': '孝经讲解', 'The Sword of Wisdom': '解义慧剑讲解', 'In Praise of Dependent Origination': '缘起赞讲解',
    'Invoking Guru Rinpoche': '七句祈祷文释讲解', 'The Thirty-Seven Practices of a Bodhisattva': '佛子行讲解', 'The Questions of the Naga King Sagara': '十善业道经讲解',
    'Praises to the Twenty-One Taras': '二十一度母赞讲解', 'Homage and Offerings to the Sixteen Elders': '十六罗汉礼供文讲解', 'Wang Du: The Great Cloud of Blessings': '怀业祈祷文讲解',
    'The Swift Bestowal of Blessings': '上师瑜伽速赐加持讲解', 'Eight Verses for Training the Mind': '修心八颂讲解', 'Points of Instructions on the Seven-Line Prayer': '七句祈祷文修法',
    'Transforming Suffering and Happiness into Enlightenment': '苦乐道用讲解', 'Heartfelt Words': '空行母三篇讲解',
    "Khenpo's Diamond: Living with Wisdom, Volume I": '365颗钻石·2018', "Khenpo's Diamond: Living with Wisdom, Volume II": '365颗钻石·2019'}

def load_src_zh():
    p = os.path.join(HERE, 'src_zh.tsv'); m = {}
    if os.path.exists(p):
        for line in open(p, encoding='utf-8'):
            if line.strip() and not line.startswith('#'):
                i, t = line.rstrip('\n').split('\t'); m[i] = t
    return m

def load_detail():
    p = os.path.join(HERE, 'src_detail.tsv'); m = {}
    if os.path.exists(p):
        for line in open(p, encoding='utf-8'):
            if line.strip() and not line.startswith('#'):
                i, zs, es = line.rstrip('\n').split('\t'); m[i] = (zs, es)
    return m
DETAIL = load_detail()

def cite(who, zh_title, en_title, i=None):
    # 出处中英都写：中文篇名（第几课）在前，英文书名 · 章节名（课号）在后
    zs, es = DETAIL.get(i, ('', ''))
    return who + ('《' + zh_title + '》' + zs if zh_title else '') + '（英译《' + en_title + '》' + (' · ' + es if es else '') + '）'

def load_examples():
    # 先读索达吉堪布译本的例句，再用慈诚罗珠堪布书中的覆盖（上师的书优先）
    rows = {}
    for fn, who in (('book_examples_sod.tsv', '索达吉堪布'), ('book_examples.tsv', '慈诚罗珠堪布')):
        p = os.path.join(HERE, fn)
        if not os.path.exists(p): continue
        for line in open(p, encoding='utf-8'):
            if line.strip() and not line.startswith('#'):
                i, book, ex, zh, flag = line.rstrip('\n').split('\t')
                rows[i] = (who, book, ex, zh, flag)
    return rows

def apply_examples(words):
    """书中例句替换课诵本例句：一词最多一句，注明书名；中文不是书中原文的标「参考译文」。"""
    exs, n, zt = load_examples(), 0, load_src_zh()
    for w in words:
        e = exs.get(w['id'])
        if e:
            who, book, ex, zh, flag = e
            w['ex'], w['exzh'] = ex, zh
            zt_ = SOD_ZH.get(book) if who == '索达吉堪布' else zt.get(w['id'])
            w['src'] = cite(who, zt_, book, w['id']) + ('' if flag == 'o' else '，中文为参考译文')
            n += 1
    return n

def apply_alts(words):
    p = os.path.join(HERE, 'book_alts.tsv'); n = 0
    if not os.path.exists(p): return 0
    m = {}
    for line in open(p, encoding='utf-8'):
        if line.strip() and not line.startswith('#'):
            z, a = line.rstrip('\n').split('\t'); m[z] = a.split('|')
    for w in words:
        bad = [x.lower() for x in m.get('-' + w['zh'], [])]
        if bad:
            w['alt'] = [x for x in w.get('alt', []) if x.lower() not in bad]
        for a in m.get(w['zh'], []):
            have = [w['en'].lower()] + [x.lower() for x in w.get('alt', [])]
            if a.lower() not in have:
                w.setdefault('alt', []).append(a); n += 1
    return n

def apply_new(words):
    """第二批新词：词表里还没有的 id 就加在最后，rank 接着往下排。"""
    p = os.path.join(HERE, 'new_words_v2.tsv')
    if not os.path.exists(p): return 0
    have = {w['id'] for w in words}; r = max(w['rank'] for w in words); n = 0
    for line in open(p, encoding='utf-8'):
        if not line.strip() or line.startswith('#'): continue
        i, zh, en, alt, say, ipa, tts, note = line.rstrip('\n').split('\t')
        if i in have: continue
        r += 1; n += 1
        words.append({'id': i, 'rank': r, 'zh': zh, 'en': en, 'alt': [a for a in alt.split('|') if a],
                      'say': say, 'ipa': ipa, 'tts': tts == '1', 'note': note, 'ex': '', 'exzh': '', 'src': '', 'bo': '', 'skt': ''})
    return n

def apply_guide(words):
    """禅修引导语：kind=phrase，单独安排，不进小测。只用书中原句。"""
    p = os.path.join(HERE, 'guide_phrases.tsv')
    if not os.path.exists(p): return 0
    have = {w['id']: w for w in words}; r = max(w['rank'] for w in words); n = 0
    for line in open(p, encoding='utf-8'):
        if not line.strip() or line.startswith('#'): continue
        i, book, en, zh, cat = line.rstrip('\n').split('\t')
        d = {'id': i, 'kind': 'phrase', 'zh': zh, 'en': en, 'alt': [], 'say': '', 'ipa': '', 'tts': True,
             'note': '禅修引导 · ' + cat, 'ex': '', 'exzh': '', 'src': cite('慈诚罗珠堪布', load_src_zh().get(i), book, i), 'bo': '', 'skt': ''}
        if i in have:
            d['rank'] = have[i]['rank']; have[i].update(d)
        else:
            r += 1; d['rank'] = r; words.append(d); n += 1
    return n

def apply(words):
    terms, counts = load_terms(), load_counts()
    n1 = n2 = 0
    for w in words:
        old = w['en']
        t = terms.get(w['id'])
        if t:
            w['en'] = t['en']; w['say'] = t['say']; w['ipa'] = t['ipa']; w['tts'] = t['tts']
            n1 += 1
        elif strip(old) != old:
            a, b = strip(old), sh(old)
            w['en'] = b if counts.get(b.lower(), 0) >= counts.get(a.lower(), 0) else a
            n2 += 1
        if w['en'] != old:
            alt = [x for x in w.get('alt', []) if x.lower() != w['en'].lower() and x.lower() != old.lower()]
            w['alt'] = [old] + alt
    apply_new(words)
    apply_alts(words)
    apply_guide(words)
    return n1, n2, apply_examples(words)

if __name__ == '__main__':
    path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, '..', 'data', 'words.json')
    d = json.load(open(path, encoding='utf-8'))
    n1, n2, n3 = apply(d['words'])
    json.dump(d, open(path, 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
    print(f'书中译法 {n1} 个，去变音符号 {n2} 个，书中例句 {n3} 条', file=sys.stderr)
