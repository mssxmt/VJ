# VJ

ブラウザだけで動作する VJ ツール。独自の世界観を組み、保存し、MIDI パッドとビート同期でライブ演奏する。映像（音入り）の録画エクスポートまでブラウザ単体で完結する。

## 特徴

### シーン = 世界
- **保存・編集・演奏の分離** — スライダー/MIDI は常にライブ出力へ。編集は Draft に行い、Save で保存、Cut で演奏へ。うっかり本番映像が変わることはない
- **2デッキ合成** — プログラム出力は2つの独立デッキの合成。Cut / Crossfade / Dip-to-color で切替。手動フェーダーは自動トランジションを現在位置で引き継ぎ、端点でコミット
- **ビート同期切替** — Tap Tempo / MIDI クロック（24 PPQN, Start/Continue/Stop/SPP）。拍・小節・4小節境界で予約が一度だけ発火。同期断はラッチし、Start/SPP でのみ復帰

### 世界観エディタ
- **5ファミリー** — Machine / Organism（既存）+ Primitives / Swarm / Ribbons。最大3レイヤー
- **6背景 + ユーザーメディア** — 単色 / グラデーション / グリッド / トンネル / ノイズ / 星野 + 自分の画像・動画（デコード検証付き、動画はミュートで映像素材のみ）
- **パレット / 照明** — シーンごとに色とライティングを保存
- **ロック付きランダム** — Variation / Remix / New world。7領域ロックで大切な部分は変えずに変奏。8候補を生成して試聴→保存

### パフォーマンス面
- **16バンク × 16パッド**（256スロット）— シーン参照型。数字キー1-9でパッド発火、`[` `]`でバンク切替
- **マクロ8本** — シーンごとのバインディング（param/min/max/invert）。中央がニュートラル
- **64内蔵プリセット** — 8世界観 × 8役割（Intro/Groove/Build/Drop/Break/Wide/Detail/Outro）。読み取り専用プロジェクト、Duplicate して編集
- **MIDI v2** — 型付きバインディング（デバイス+メッセージ+ターゲット+モード）。pickup、note二重発火防止、CC閾値crossing。パッド/バンク/クロスフェーダー/Blackout/トランスポート/マクロ全部学習可能。v1マッピング自動移行

### オートメーション（演奏者保護付き）
- **Manual Hold** — ノブを掴んだ瞬間そのパラメータは自動制御を離脱。Latch / Timed（2秒後250msで滑らかに復帰）
- **Motion Assist** — LFO+音声変調（旧AUTO）
- **Variation Assist** — N小節ごとにロックを守った構造変奏を自動生成・クロスフェード
- **Auto Director** — dwellBarsごとにシーン自動進行。手動ローンチで即pause、明示Resumeでのみ再開

### 保存と入出力
- IndexedDB永続化。未保存Draftはリロード後に復元提案
- **.vj.zip アーカイブ** — シーン+参照メディアを1ファイルに。import は全検証してからコミット（既存データは壊さない）。素材なしprojectはJSON単体でも可

### オーディオリアクティビティ
- スペクトラルフラックス + 帯域別解析でパーツをバラバラに駆動
- パーツごとに固有のescape方向・感度・減衰・時間ラグ
- 低域キックで衝撃波/パーティクル/フラッシュ、高域でEMPビーム、グリッチ

### 録画エクスポート（音入り）
- **WebM** — フル解像度・即ダウンロード
- **MP4** — 停止後に ffmpeg.wasm で1080pトランスコード

## 動作環境

- **推奨ブラウザ**: Chrome / Edge（Web MIDI・MP4録画ともに対応）。FirefoxはWeb MIDI非対応
- WebGL2 対応の GPU / ブラウザ
- マイク/ライン入力を使う場合は入力デバイスへのアクセス許可が必要
- MP4エクスポートは停止後に ffmpeg.wasm コア(~30MB)をCDNからロードして変換します

## セットアップ

```bash
npm install      # 依存パッケージのインストール
npm run dev      # 開発サーバ起動 (http://localhost:5173)
npm run build    # プロダクションビルド
npm test         # ユニットテスト実行
```

## 操作方法

### キーボード

| キー | 動作 |
|------|------|
| `H` | UI パネルの表示 / 非表示 |
| `F` | フルスクリーン切り替え |
| `Space` | Motion Assist（旧AUTO）の ON / OFF |
| `R` | オブジェクトの再生成（ランダムシード） |
| `P` | パターン切替（Machine ↔ Organism） |
| `E` `G` `B` `T` | EMP / グリッチ / ブルーム / HUD |
| `O`（ホールド） | パンチイン（ズーム+魚眼） |
| `1`–`9` | 現在のバンクのパッド 1–9 をローンチ |
| `[` `]` | バンク切替 |

### 基本ワークフロー

1. **Build** — World エディタでパレット/背景/レイヤーを組み、Variation で変奏を試し、Save でシーン化
2. **Assign** — パネルの Assign モードでパッドにシーンを割当（16バンク×16）
3. **Perform** — パッド/数字キーで切替。Crossfader・Blackout・Tap Tempo は Performance 行で。トランジション種別（Cut/X-fade/Dip）と量子化（Free/Beat/Bar/4bars）を武装してからローンチ可能

### オーディオソース

パネル左上のドロップダウンで入力デバイスを選択（選択=開始、初回のみ許可プロンプト）。`— input off —`で停止。
- **マイク / ライン入力** — 解析ソースに（スピーカーには出力されません）
- **File** — ローカル音声ファイルを再生しながら解析（スピーカーにも出力）

### MIDI ラーン

1. 割り当てたいパラメータの横の `M` ボタン、または MIDI エディタでターゲット（パッド/バンク/アクション/マクロ）を選択して Learn
2. MIDI コントローラのノブ/パッドを動かす
3. 割り当てられます（localStorageに保存、次回起動時に復元）

## 技術スタック

- [React 19](https://react.dev/) + [Vite](https://vite.dev/) + TypeScript
- [three.js](https://threejs.org/) / [react-three-fiber](https://docs.pmnd.rs/react-three-fiber) / drei
- [postprocessing](https://github.com/pmndrs/postprocessing)（ポストエフェクト）
- [zustand](https://github.com/pmndrs/zustand)（状態管理）
- [fflate](https://github.com/101arrowz/fflate)（プロジェクトアーカイブ）
- [ffmpeg.wasm](https://github.com/ffmpegwasm/ffmpeg.wasm)（MP4トランスコード）
- Web Audio API（解析・オンセット検出）
- Web MIDI API（MIDI ラーン・クロック同期）
- IndexedDB（シーン・メディア・設定の永続化）

## ライセンス

MIT
