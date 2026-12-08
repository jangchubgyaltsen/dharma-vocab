"""把词库表转成 App 用的 data/words.json。

用法（在 dharma-vocab 数据目录里跑，只用 Python 标准库）：
    python3 tools/build_words.py CORE_TSV PRON_TSV OUT_JSON --version v1.1

CORE_TSV：core_v1.tsv（列：id, zh, en, en_alt, bo, wylie, skt, pron_hint, gloss_zh, ex_zh, ex_en, ex_src, sources, status, rank）
PRON_TSV：每个词的英文拼读（列：id, say, ipa, tts），say 用「·」分音节、重读音节大写，如 boh·dee·CHIT·tah；
          tts=0 表示手机语音读不准（梵藏词）。
只输出 App 要用的字段；不放 84000 的定义原文、威利转写或来源明细。
"""
import argparse, csv, json, os, sys, datetime

HERE = os.path.dirname(os.path.abspath(__file__))

def load_titles():
    rows = []
    path = os.path.join(HERE, 'src_titles.tsv')
    if os.path.exists(path):
        for line in open(path, encoding='utf-8'):
            if line.startswith('#') or '\t' not in line:
                continue
            en, zh = line.rstrip('\n').split('\t', 1)
            rows.append((en.strip(), zh.strip()))
    rows.sort(key=lambda r: -len(r[0]))
    return rows

def clean_src(src, titles):
    """课诵集例句的出处：按英文篇名换成干净的中文篇名；对不上的只留英文篇名。"""
    if not src:
        return ''
    en = src.split(' / ')[0].strip()
    for key, zh in titles:
        if en.startswith(key):
            return '喇荣课诵 · ' + zh
    short = en.split(':')[0].strip()
    return '喇荣课诵 · ' + (short if len(short) <= 40 else short[:38] + '…')

def split_alt(s):
    if not s:
        return []
    for sep in ['|', ';', '；', '/']:
        if sep in s:
            return [x.strip() for x in s.split(sep) if x.strip()]
    return [s.strip()]

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('core'); ap.add_argument('pron'); ap.add_argument('out')
    ap.add_argument('--version', default='v1')
    a = ap.parse_args()
    titles = load_titles()
    pron = {}
    with open(a.pron, encoding='utf-8', newline='') as f:
        for r in csv.DictReader(f, delimiter='\t'):
            pron[r['id'].strip()] = r
    words, missing = [], []
    with open(a.core, encoding='utf-8', newline='') as f:
        for r in csv.DictReader(f, delimiter='\t'):
            if (r.get('status') or '').strip() in ('删', 'delete'):
                continue
            wid = r['id'].strip()
            p = pron.get(wid, {})
            if not p.get('say'):
                missing.append(wid)
            words.append({
                'id': wid,
                'rank': int(r['rank']) if (r.get('rank') or '').strip().isdigit() else 9999,
                'zh': r['zh'].strip(), 'en': r['en'].strip(), 'alt': split_alt(r.get('en_alt', '')),
                'say': (p.get('say') or '').strip(), 'ipa': (p.get('ipa') or '').strip(),
                'tts': (p.get('tts') or '1').strip() not in ('0', 'false', 'no'),
                'note': (r.get('gloss_zh') or '').strip(),
                'ex': (r.get('ex_en') or '').strip(), 'exzh': (r.get('ex_zh') or '').strip(),
                'src': clean_src((r.get('ex_src') or '').strip(), titles),
                'bo': (r.get('bo') or '').strip(), 'skt': (r.get('skt') or '').strip(),
            })
    words.sort(key=lambda w: w['rank'])
    # 以上师英文书的译法为准（见 tools/book_terms.tsv）
    sys.path.insert(0, HERE)
    from apply_book_terms import apply
    apply(words)
    out = {'version': a.version, 'updated': datetime.date.today().isoformat(),
           'note': '词条为自行整理；参考 84000、NTI Reader（佛光山，CC BY-SA 3.0）、喇荣课诵集。',
           'words': words}
    with open(a.out, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=0)
    print(f'{len(words)} words -> {a.out}; missing say: {len(missing)}', file=sys.stderr)
    if missing:
        print('  ' + ', '.join(missing[:30]), file=sys.stderr)

if __name__ == '__main__':
    main()
