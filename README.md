# 佛法英文词汇背诵

给两位中文母语的修行人背藏传佛法常用词的英文说法：看中文先开口说英文，再翻卡、听读音、自评，复习时间由 FSRS 安排。手机浏览器打开，可添加到主屏幕离线使用。

## 文件

- `index.html`、`style.css`、`app.js`：整个 App，没有构建步骤。
- `data/words.json`：词表。改词只改这个文件；已学的进度按词的 `id` 保存，换词表不会丢。
- `vendor/ts-fsrs-5.4.2.umd.js`：FSRS 复习算法（[ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs)，MIT）。
- `sw.js`：离线缓存。改了程序文件后，把里面的 `VERSION` 加一，手机才会更新。
- `tools/build_words.py`：把整理好的词库表（TSV）转成 `data/words.json`。

## 词条字段

| 字段 | 说明 |
| --- | --- |
| id | 固定不变的编号，进度靠它对应 |
| rank | 学习顺序，小的先学 |
| zh / en / alt | 中文、英文首选说法（以喇荣课诵集英文版为准）、其他常见说法 |
| say / ipa | 拼读（`·` 分音节，重读音节大写，如 `boh·dee·CHIT·tah`）、音标 |
| tts | `false` 表示手机语音读不准（梵藏词），界面提示以拼读为准 |
| audio | 可选，`audio/` 下的标准读音文件名，有它就播文件 |
| note | 一句中文解释 |
| ex / exzh / src | 例句（英 / 中）和出处 |
| bo / skt | 藏文、梵文 |

## 进度与备份

进度只存在各自手机的浏览器里（localStorage），按学习者分开。「我的 → 导出进度」生成备份文件，「从备份恢复」导回。

## 资料来源

词条由本项目自行整理。参考了 84000 术语表、[NTI Reader 佛教词典](https://ntireader.org/)（佛光山，CC BY-SA 3.0）、喇荣课诵集（中文版、英文版）。仅供个人非商业学习使用。
