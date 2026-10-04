# VJ World Builder / Scene Performance 実装計画

作成日: 2026-10-04
状態: 提案。アプリケーションは未変更。この文書は実装担当モデルに依存しない引き継ぎ仕様。

## 1. 目指す体験

「音に反応する一つのオブジェクト」から、「自分の世界観を作り、その世界をライブで演奏する楽器」へ拡張する。

優先順位は次の通り。

1. 自分で形・質感・色・背景・動きの組み合わせを作れる。
2. 気に入った表現を保存し、何度でも呼び戻せる。
3. 同じ世界観の変奏を大量に作り、曲の展開に合わせて切り替えられる。
4. MIDIで意図した操作ができ、自動化はその意図を邪魔しない。
5. 本番中に黒画面、急な値飛び、保存データ消失を起こさない。

プリセットの追加だけでは、全ユーザーの作品が似やすい。プリセットを完成品ではなく、分解・組み替え・変奏できる出発点にする。

本計画での「自由」は、複数レイヤーと公開された編集項目の組み合わせを意味する。汎用3Dモデラーや任意コード実行環境は作らない。

## 2. 現状と根拠

現行ソースを正とする。既存の古い計画書には現在の見た目と異なる記述があるため、そこに実装を戻さない。

| 領域 | 確認した実装 | 設計への影響 |
|---|---|---|
| アプリ構成 | `src/App.tsx:47-70`。単一Canvas、MachineObject、Effects、CameraRig、HudLayer | Canvasを増やすのでなく、その内部にデッキと最終合成を設ける |
| 背景・照明 | `src/App.tsx:22-43,51-56`。黒背景、固定ライト、RoomEnvironment | シーンデータとして編集可能にする。反射環境と背景は別の設定 |
| 形状 | `src/machine/generate.ts:24-65`。machine/organism、seed、complexity、partCount、symmetry等 | 現行generatorを残して世界編集の一部にする |
| 形の個性 | `src/machine/generate.ts:101-106`。規則を厳しくした過去の方式は似た箱形になり撤回 | 新generatorもseed違いだけでなくシルエットの多様性を目視評価 |
| 質感 | `src/machine/MachineObject.tsx:114-166`。配色・質感がコード固定 | 暗いクロームを既存プリセットに移し、全ユーザー共通の制約にしない |
| パラメータ | `src/control/store.ts:13-30`。単一valuesとmodule-global modulation | シーン、デッキ、一時的演奏値を分離しないと独立した2画面を混ぜられない |
| 自動化 | `src/control/auto.ts:16-55`。LFO＋音、16 onsetでseed更新 | onset数は拍数ではない。拍同期用transportが別途必要 |
| MIDI | `src/midi/midi.ts:37-64`。controlKey→paramId | scene launch等のactionと、連続値parameterを分離 |
| MIDI保存 | `src/midi/mapping.ts:25-38`。デバイスを含まないキー、JSON保存 | 既存割当の移行と複数機器の衝突対策が必要 |
| UI | `src/ui/Panel.tsx:97-160`、`src/index.css:3-8`。320pxのパラメータパネル | 大量シーン用のライブラリ、編集、演奏画面が必要 |
| 録画 | `src/ui/Panel.tsx:59-76`。最初のcanvasをqueryして渡す | サムネイル用canvas追加前に本番canvasの明示参照へ変更 |
| 乱数 | `src/lib/random.ts:1-20`。seed付きPRNGあり | 新しい乱数ライブラリを入れず再利用 |

実行調査: `npm run dev -- --host 127.0.0.1 --port 5179`で起動し、ブラウザで現行UIと描画を確認。PキーでMachine→Organismの表示切替を確認。自動ブラウザではMIDI許可が拒否されたため、実機MIDI、音声入力、性能、録画は今回検証していない。以降の性能値は目標であり実測結果ではない。

## 3. 完成スコープと後続候補

### この計画で完成させるもの

- シーン保存、複製、名前、タグ、検索、お気に入り、並べ替え、プロジェクト入出力。
- 最大3オブジェクトレイヤー、背景、素材、配色、照明、カメラ、FX、HUDの編集。
- 既存2種＋新規3種のオブジェクトファミリー。
- 6種のプロシージャル背景＋ローカル画像/動画背景。
- パラメータ/領域ロック付きランダム生成、変奏候補、Undo/Redo。
- 64個の内蔵シーン。8世界観×8演奏上の役割。単なるseed違いを64個とは数えない。
- 16パッド×16バンク、計256配置枠を持つセットリスト。ライブラリは枠と独立し、1,000シーンで検証。
- Cut、Crossfade、Dip-to-color、MIDIクロスフェーダー。
- 内部テンポ、Tap Tempo、外部MIDI Clockによる切替予約。
- パラメータ変調とシーン進行を分けた自動化。
- 既存音声入力、録画、Punch、HUD、Machine/Organism表現の維持。

### 後続候補。上記の完了条件には含めない

GLB/glTF読込、任意shader/node editor、AI生成、クラウド共有、Ableton Link、OSC、NDI/Spout/Syphon、複数出力のルーティング。画像/動画背景は今回に含むが、素材ライブラリや外部URLからの取得は含めない。

幾何形状のモーフは後続。異なるgenerator間で頂点を補間するのはCrossfadeとは別機能なので、最初から約束しない。

## 4. 表現アイディアと編集仕様

### 4.1 世界を分解する単位

| 要素 | 編集内容 |
|---|---|
| Object layers | 種別、seed、数、構成、配置、回転、サイズ、可視、質感、音への反応 |
| Background | 種別、色、密度、速度、奥行き、画像/動画、音への反応 |
| Palette | main / accent / background / emissionの4色 |
| Material | chrome、matte、emissive、wire、translucent。色・roughness・metalness・opacity |
| Lighting | key/fill色・強度、環境反射強度。背景の明るさとは独立 |
| Motion | 回転、脈動、散乱、変形、速度、反応帯域 |
| Camera | 距離、FOV、軌道、シェイク、注視点 |
| FX / HUD | 現行FX、強度、HUD表示・密度・色 |

共通の3D変換はposition XYZ、rotation XYZ（UIは度、保存はradian）、scale XYZ。レイヤー順は管理/選択順であり、通常の3D描画はdepth testに従う。wireは線描画、translucentは軽量な透明表現とし、物理屈折や多層透過を必須にしない。透明レイヤー同士の交差には限界があることをUIヘルプに明記。

### 4.2 オブジェクト5ファミリー

| ID | 役割 | 専用編集 |
|---|---|---|
| machine | 現行の異形機械 | complexity、partCount、symmetry、scaleSpread、パーツ群の許可/重み |
| organism | 現行の流体金属、有機塊 | 現行構造設定、枝/球の比率、伸び、パーツ群の許可/重み |
| primitives | 幾何学彫刻、結晶状の集合 | box/sphere/icosahedron/torus、count、ring/grid/cloud配置、間隔 |
| swarm | 星、胞子、粒子の群れ | count、spread、size、orbit/drift、音による拡散 |
| ribbons | 流線、軌道、光の帯 | strandCount、長さ、幅、曲率、twist、速度 |

machine/organismは現行のtree→flatten→scatter/convulsionを再利用。新規種別を無理にMachinePartへ押し込まない。primitivesはInstancedMesh、swarmはPoints/instancing、ribbonsは事前確保bufferの更新を基本とする。

幾何形状の再生成が必要な項目とuniform/transformだけを変える項目をregistryで区別する。構造設定のドラッグ中は更新を最大10Hzにまとめ、pointerup時の最終値は必ず反映。音やLFOでpartCount/seedを毎フレーム変更しない。

### 4.3 背景

- solid: 単色。現在の黒背景を維持できる。
- gradient: 2色、linear/radial、向き。
- grid: 格子、奥行き、密度、進行速度。
- tunnel: 円/多角形、奥行き、回転、進行速度。
- noise-field: 霧状/等高線状のプロシージャル模様。
- starfield: 奥行き粒子、密度、移動速度。
- image / video: ユーザーの素材。fit=contain/cover、位置、明度、tint。動画はloop、速度、開始位置。

背景は独立seedと独立設定を持つ。主役のseedを変えても背景は変わらない。全画面shader型と奥行き型を同一コンポーネントに押し込まず、小さなregistryで切替える。

動画はmutedで描画素材として使う。解析音源は既存のaudioEngineからのみ取り、動画の音声を勝手に混ぜない。MIDIだけで動画再生を始められない場合に備え、セット開始時の明示的な「Enable media」操作で再生許可を得る。失敗した素材はReadyにしない。

### 4.4 世界観プリセット

| 世界観 | 主役/背景の方向 | 主な色・動き |
|---|---|---|
| Industrial Relic | 異形機械、暗いgrid、細いHUD | graphite/cyan、硬い切返し |
| Mercury Garden | organism＋ribbons、霧状背景 | silver/violet、柔らかな脈動 |
| Neon Architecture | primitivesの反復、tunnel | magenta/cyan、規則的な展開 |
| Deep Sea | organism＋swarm、深いgradient | navy/teal、ゆっくりした漂い |
| Crystal Ritual | icosahedron群、radial gradient | amber/white、対称回転 |
| Ink Void | 黒いribbons、明るいnoise-field | black/ivory、余白と線 |
| Solar Dust | swarm＋torus、starfield | orange/gold、広がる運動 |
| Signal Ritual | wire機械/幾何形状、grid、HUD | monochrome/green、離散的な動き |

各世界観に Intro / Groove / Build / Drop / Break / Wide / Detail / Outro を用意する。役割は最低2軸（構図、レイヤー、背景、運動、FX）を変える。Introは低密度/低反応、Buildは増す動き、Dropは強い反応、Breakは運動/FXを引く、Wide/Detailは構図自体を変える。単にbloomだけを変えた水増しは禁止。

新規初期状態は既存Machineの見た目を維持する。明るい背景や暖色は選べるようにするが、既存作品の方向性を勝手に塗り替えない。

### 4.5 ランダムではなく変奏を作る

ユーザー操作を3つに分ける。

- **Variation**: 世界観、generator、palette、素材参照は維持。seed、配置、動き等の許可範囲だけ変更。
- **Remix**: ロックされていないObject / Background / Palette / Material / Motion / FXから選択領域を組み替え。
- **New world**: 選んだスタイル制約内で世界全体を生成。ロックはこの操作でも必ず尊重。

ロックは領域と個別パラメータの両方。領域ロックは配下全体に優先。paletteを固定し背景だけ変える、主役を固定し動きだけ変える等が可能。

ランダム強度0では変更なし。連続値は現在値から許容幅×強度だけ変える。離散値は強度に応じた確率で、互換候補にだけ変更。外部画像/動画を勝手に別ファイルへ差し替えない。全ロックなら「変更可能な項目がありません」と返し、Undo履歴を増やさない。

各領域の乱数は `hash(seed, domain, stableLayerId)` で分割して既存createRngへ渡す。他領域に項目を追加しても、背景の抽選が連鎖的にずれない。アルゴリズム版と生成seedを保存する。同じ入力・版・seedなら同じSceneDocumentになる。ただし音声反応とGPUの最終ピクセル一致までは保証しない。

候補を8個作成し、静止サムネイルで比較→選択→別シーンとして保存。候補8個を同時にライブ描画しない。サムネイル生成はCueもDraftも載っていない非出力deckを一時利用し、予約済みCueを追い出さない。両deck使用中は文書生成だけ済ませ、描画を延期して「Preview pending」と表示する。処理はキャンセル可能にし、本番のフレームが優先。Randomizeは1回のUndoで丸ごと戻せる。

## 5. シーンライブラリと本番操作

### 5.1 用語

- Scene: 保存された世界の設計図。ライブ操作しても自動で上書きしない。
- Draft: 編集中のコピー。明示Save / Save as、未保存表示、Undo/Redo。
- Deck A/B: 最大2つの実行インスタンス。同じSceneを載せても運動/FX状態は独立。
- Program: 観客と録画に出る最終合成結果。
- Cue: 次に使うシーン。読み込み中とReadyを区別。
- Bank/Slot: MIDIパッドの配置。Scene本体ではなくstable sceneIdを参照。
- Setlist: 16バンク×16スロットと再生順。空スロットを許可。

### 5.2 画面

**Buildモード**: 左=ライブラリ（タグ/検索/お気に入り）、中央=編集中のプレビュー、右=Object/Background/Look/Motion/FX/Automation、下=変奏候補。Programとは別のDraftを編集する。

**Performモード**: 上=Program、Cue静止画、現在/次の名前、BPM、同期ソース、Ready状態。中央=4×4パッドとバンク切替。下=Crossfader、Cut/Take、8マクロ、AUTO設定、Blackout。録画/音源は常時アクセス可能。

本番中のBuildで第三のライブsceneを増やさない。非出力deckが空いていればDraftのライブpreviewに利用し、両deck使用中は保存済み静止previewと編集だけ。CutやMix中にDraftを自動適用しない。「Apply to Cue」で明示適用する。

UIは既存React/CSSを使い、今回のためだけにデザインフレームワークを追加しない。スライダーとMIDI Learnには関連付いたlabelを付ける。テキスト入力、select、contenteditable、IME中は演奏キーを奪わない。色だけでPlaying/Queued/Readyを区別しない。

### 5.3 ライブラリの操作

名前、タグ、favorite、duplicate、delete、search、sort、bankへの配置。大量カードは表示範囲だけDOM化し、サムネイルは遅延ロード。削除にはUndoを用意する。出力中・Cue・pendingが参照するSceneは削除不可にして理由を表示する。それ以外の削除では、参照スロットを空にする変更とScene削除を同じtransactionに含め、Undoでも両方を復元する。

256枠は演奏配置の数であり保存数の制限ではない。1,000シーン保存/検索を受け入れ検証対象にする。ブラウザ容量以上の「無制限」はうたわない。

スロットの表示番号1–16は、データではindex 0–15。MIDIのスロット番号と画面上の番号の変換は入口1箇所で行う。名前変更/並べ替えでMIDI割当が壊れない。

### 5.4 切替仕様

- 初期操作モードはDirect Launch。パッド押下でCue準備→指定タイミングでTake。
- Cue Onlyを選べば、パッドは準備だけ。Take/Cut/フェーダーで本番へ出す。
- Quantize: Off / 1 beat / 1 bar / 4 bars。最初は4/4固定と明示。
- Transition: Cut / Crossfade / Dip-to-color。初期durationは1 bar、自由指定は0–16 beatsまたは0–10秒。
- Crossfadeは2枚の完成フレームを混ぜる。geometryやenumを補間しない。
- Dipは前半で指定色へ、後半で次シーンへ。初期色は黒。暗転を避けたいセットはCrossfadeを使う。
- 手動crossfaderは物理的なA/Bに固定。0=A、1=B。自動Take後にA/Bの意味を勝手に反転しない。
- 中間位置では両deckが出力中なので、どちらにも新しいシーンをloadしない。要求は1件のpendingに保存。端点到達で隠れたdeckへloadする。
- 自動transition中の新launchもpending 1件。連打は最後の要求だけ残す。現在のtransitionを途中で別の意味に差し替えない。
- pending先が未Readyなら現在の出力を維持。拍境界に間に合わなければ次の境界へ延期し「Loading」を表示。黒画面で穴埋めしない。
- Takeの時間進行は経過時間から算出し、フレーム数に依存しない。開始時にduration秒数を確定し、途中のBPM変更で混合率を逆行させない。
- 手動fader入力は自動transitionを現在のmix位置で解除。scene auto-advanceは一時停止。pickup方式で現在位置を捕まえるまで値を動かさない。
- Cancelはまだ始まっていないpendingだけ取消。発火済みtransitionは通常完了、または手動faderで引き継ぐ。

再launchは同じSceneでも新runtimeとして先頭から再生する。Cue準備中に進めた試描画の時間や音声envelopeは本番へ持ち込まず、Take開始時にlocal time、RNG、camera、粒子、Punch、historyを初期化する。動画は指定開始位置のフレームをprepareし、Take開始で再生。同期LFOだけはglobal beat位相に追従し、free-running LFOはlocal timeから開始する。Take完了後の隠れたdeckは休止し、手動faderで再び出す場合は休止位置から再開して巨大なdeltaを積分しない。

CutはReadyなCueがあれば即時にそのdeckの端点へ移動する。Cue未Readyなら切替せずエラー表示。中間mixでCueがない場合はfocus=A/BのReadyなdeckへ切る。両deck未Readyの起動直後のみ初期黒背景を表示する。Direct Launchのquantize OffはReadyになった次のframeでTakeする。

BlackoutはProgramに最後に掛ける黒マスクで録画にも含む。Scene/Draftを変更しない。Freezeは別機能で今回は必須にしない。

### 5.5 マクロ8個

Energy / Motion / Density / Color / Space / Texture / FX / Mutation を初期ラベルとする。ユーザーが名前と割当を変更可能。各Sceneにmacro→複数parameterのmin/max/curve/invertを保存する。

Energyは変形・発光・反応、Motionは回転/移動、Spaceはcamera/background奥行き等。DensityやMutationはGPU構造の再生成を毎フレーム誘発させず、表示率/変形幅を操作する。構造seed変更は独立したVariation action。未割当macroはdisabled表示し、効いているふりをしない。

マクロ値はデッキごとの演奏overlay。Sceneに保存する場合は明示Captureを使う。globalな8ノブはfocus=A/B/bothへ適用できる。bothの場合は同じ0–1入力を各Sceneの別のマッピングに解決する。

## 6. 状態とデータ契約

### 6.1 永続データ

`src/scenes/types.ts`に次を定義する。シリアライズ可能なデータのみ。THREE object、Map、Texture、DOM、AudioNodeを含めない。

| 型 | 必須フィールド / 制約 |
|---|---|
| ProjectDocument | schemaVersion=1、id、name、scenes、setlists、activeSetlistId、asset metadata、createdAt、updatedAt |
| SceneDocument | id、revision、name、tags、favorite、generatorVersion、seed:uint32、layers[0..3]、background、palette、lighting、camera、effects、hud、macros[8]、automation、randomization、transitionDefaults |
| ObjectLayer | stable id、enabled、generator discriminantと種別固有config、transform、material、motion。generator変更は旧configを残さず新種別defaultへ |
| BackgroundConfig | kindで分かれるunion。procedural種別はseed/config、image/videoはassetId/fit等 |
| MacroBinding | target、min、max、curve（linear/easeIn/easeOut）、invert。targetは連続かつ変調可能なparameterだけ |
| MacroDefinition | id、name、defaultValue、bindings。初期defaultValue=0.5。各bindingのmin/maxはtarget単位の到達値 |
| ModulationRoute | stable id、source、target、amount、offset、frequency/beatDivision、enabled |
| RandomizationPolicy | lockedDomains、lockedTargets、allowedGenerators/backgrounds、parameterRanges、styleId、algorithmVersion |
| Slot | sceneIdまたはnull、任意のtransition override。Scene内容をコピーしない |
| Setlist | id、name、banks[16]、各slots[16]、orderedSlotRefs、autoAdvance設定 |
| AssetMetadata | id、sha256、name、mime、byteSize、width、height、duration（videoのみ） |

`ParamTarget`は文字列を場当たり的に組み立てず、scope（scene/layer/global）、layerIdが必要な場合のID、registry keyを持つ。deck A/B/focusの解決はcommand側で行い、Scene文書にdeck IDを保存しない。

Sceneの数値は有限値のみ、paletteは正規化した色、transform等も有界。max3層、タグ最大32個、名前最大120文字、1project内のID一意、全sceneId/assetId参照の存在を検証する。未知schemaVersionは拒否し、古い版は明示migrationを通す。未知parameter/generatorを黙って削除して成功扱いしない。

### 6.2 グローバルに残すもの

音声デバイス、audio.gain/onsetSense、MIDI接続/割当、テンポ/transport、録画設定、Program brightness/Blackout、UI選択、GPU品質設定。シーン切替で音源やREC状態を変えない。`hud.recBurnIn`は録画方針としてglobal、それ以外の見た目はScene。

### 6.3 ランタイム

- LibraryStore: 正規化Scene文書とメタデータ。GPUとは無関係。
- EditorStore: selectedSceneId、Draft、undo/redo（50編集単位）、dirty、保存結果。
- PerformanceStore: bank、focusDeck、cue、pending、mix、transition、blackout。画面表示が必要な低頻度状態。
- DeckRuntime A/B: 読込snapshot、base values、manual overlay、macro values、modulation buffer、RNG、geometry handles、camera、HUD texture、effect envelopes。
- TransportRuntime: beat位置、bpm、clock source、running、sync health。フレーム更新はmutable状態。

毎フレームZustandへ全値を書き戻さない。documentは不変更新、描画runtimeは事前確保した配列/オブジェクトを再利用。UIのeffective値表示は最大15Hz程度に間引く。

### 6.4 パラメータ評価順

1. Scene保存値。
2. deck manual absolute overrideがあれば置換。
3. macroによるoffsetの合計。
4. audio/LFO routeによるoffsetの合計。
5. 型に応じたclamp/step。

ただし直接操作したtargetはmanual holdとなり、そのtargetへのmacro/modulationを停止して手動値を出す。本番の初期方式はLatchで、「Release」またはScene再launchまで保持する。自動復帰を好むユーザーはTimedを選択でき、初期hold=2秒（最後の操作から）、その後250msで自動値へ戻す。Release時にmanual overrideを取り除き、現在のScene保存値＋macro＋modulationを復帰先として計算する。新Sceneのload時にdeckのmanual override/holdは初期化し、物理ノブ側はpickup待ちへ。

単純な「MIDIが最優先」という曖昧な仕様にしない。UIとMIDIの直接操作は同じ優先度で最後の入力が勝つ。Punch等のmomentaryは専用envelopeとして適用する。構造値、enum、assetIdは連続modulation不可。

macro offsetは `map(value) - map(defaultValue)`。mapはinvert適用後の0–1値にcurveを掛け、bindingのmin/maxへ写像する。これにより初期macro位置ではSceneの見た目を変えず、複数macroの加算順にも依存しない。manual hold中にmacroを動かしても、そのtargetは明示Releaseまで保持する。Scene内のmacro/routeはglobal音源・録画・crossfaderをtargetにできない。

保存はDraftのbase値。実行時のLFO瞬間値を勝手に焼き込まない。Capture liveは現在の解決済み値を新Sceneへ明示的に取り込み、modulation設定も残すか無効化するかを選択。初期選択は無効化して二重に効果が掛からないようにする。

## 7. レンダリング契約

### 7.1 最大2デッキ、1出力Canvas

`App`はaudio/transport/frame driver、2つのSceneRuntime、Program compositor、UIを所有する。各デッキは独立したTHREE.Scene、Camera、RenderTarget、FXチェーンを持つ。R3F portal等で同一rendererを共有する。

通常は出力deckだけを毎フレーム描画。Cueはload/compile/最初の1フレームを準備してReadyにする。transition中と手動mix中だけ2deckをフル描画。保存済み1,000SceneはJSON/thumbnailであり1,000個のTHREE.Sceneではない。

Scene固有のBloom/Punch/AGX/Chroma/HUD/Glitch/Grain等を各deckで処理してから合成する。現行Effectsのpass順を維持し、HUDをFisheyeと同じpassに入れない。AGXは各deckで1回、最後の合成で再tone-mapしない。混合はtone-map済みのlinear値で行い、display色空間への変換は最終出力で1回。片側mix=0/1で既存と同じ明るさを確認する。

REC焼込みはglobalの可視/時刻/配置を共有し、各deckのHUDへ同じ値で描く方式を採用する。これなら現行のGlitch等でREC表示も劣化する表現を保てる。crossfade中のRECは各deckのFX差に応じて混ざるが、最終Programでもう一度重ねない。MP4の既存16:9 cover-cropとHUD safe areaを維持する。

最終Program canvasをrefで登録し、録画はそのrefを受け取る。DOM順やquerySelectorには依存しない。UI、Cueサムネイル、ファイル選択UIは録画に入れない。

### 7.2 フレーム順

1. audioEngine.updateを1回。
2. transport更新とcommand queue/切替予約の解決。
3. 各deckのmanual hold、macro、modulation、Punch envelope更新。
4. 各deckのobject変形とカメラ更新。
5. そのdeckの変形済みobjectとcameraからHUDを更新。
6. 各deckをRenderTargetへ描画してFX処理。
7. mix、Program brightness、Blackoutを合成しcanvasへ1回出力。

登録順への暗黙依存を避ける。R3F負priorityで更新フェーズを明示し、最終正priorityのdriver一つが描画を引き受ける。各deckのEffectComposerが勝手に画面へrenderしないよう、手動render制御へ揃える。更新順の変更は現在の音声反応/カメラとの見た目を比較する。

### 7.3 共有資源と寿命

immutable geometry、フォント、PMREMは共有cacheとしてよい。opacity/color/uniformが変わるmaterial、HUD texture、orientation、tracking、Punch/FX envelope、camera制御はdeckまたはlayer所有にする。片側をunmountして他側のtexture/materialをdisposeしない。

特に `KickBurst.PARTICLE_GEO`、`EmpBeam.SPARK_GEO` は動的bufferであり、immutable共有geometryと区別する。複数layerのorientation/追跡IDはlayerIdで分離する。HUDは全対応layerの候補をdeck単位で集めMAX_TRACKED内へ選別。EMPはSceneに保存するprimaryLayerIdの向きへ追従し、該当layerが無効/存在しなければ描かない。primaryLayerIdは最初のlayerを初期値とし、layer削除時に次の有効layerまたはnullへ更新する。平坦化済みの完全アフィン行列は維持し、TRS再構成でshearを落とさない。

共有cacheはAppが寿命を持ち、deck所有資源はdeck unload時にdispose。フルスクリーン/resizeで両RenderTargetとHUD解像度を整合させる。prepareにはrequest tokenを付け、古い非同期load完了が新しいCueを上書きしない。

### 7.4 負荷方針

初期qualityはoutput DPR上限1.5、cueサムネイル320×180。目標機材/Chrome/WebGL2を記録して、1080pで通常60fps、2deck遷移は少なくとも30fpsを目標に実測する。数値は保証ではなく出荷判定用の目標。

partCount×symmetry×layer数の実描画量を積算する。単項目のmaxだけで安全と判断しない。全内蔵presetは各qualityのbudget内で作る。品質変更はユーザーが選び、低負荷モードはpostFX解像度/粒子表示数を下げるがScene保存値は書き換えない。詳細budgetはP03で計測して固定し、未測定の三角形数を根拠なく仕様化しない。

## 8. MIDIと時間同期

### 8.1 共通command入口

UI、keyboard、MIDI、AUTOから直接各storeを書き換えず `dispatch(command, source)` を通す。音声解析は入力であってUI commandではない。commandは最低限次を持つ。

- scene.cue(sceneId)、scene.launch(sceneId)、slot.launch(bankIndex, slotIndex)
- scene.next / previous、bank.next / previous、transition.take / cut / cancel
- performance.crossfade(value01)、performance.blackout(pressed)
- parameter.set(target, deckSelector, value)、macro.set(index, deckSelector, value01)
- variation.generate(scope)、automation.toggle(group)、automation.resume
- punch.hold(pressed, deckSelector)

Next/Previousはsetlistの有効orderedSlotRefs上で移動し、空枠は飛ばす。順序の末尾は初期設定ではwrap。ライブラリの検索結果順で本番のNextを変えない。

slot.launchは受付時点でbank/slot→sceneIdを解決し、予約後のbank変更で別Sceneにすり替わらない。bank変更だけではProgramを変更しない。空slot/空setlistは理由付きno-op。cue/launchはその時点の保存revisionをsnapshotにし、待機中の編集Saveを勝手に混入させない。command結果はaccepted / no-op(reason) / rejected(reason)を返し、非同期prepare結果はrequestIdで別通知する。

### 8.2 MIDI mapping v2

mappingは `deviceBinding + message(type/channel/number) + target + behavior + range/curve + takeover`。

- note-on velocity>0はpress、note-off/velocity0はrelease。トリガーはpressで1回だけ。
- CC absoluteは連続値。toggleは閾値crossingによるedgeで切替し、値が非0のたびに反転しない。
- momentaryはpress/releaseの両方を処理。入力機器/キーごとにhold所有者を記録し、切断/blur時はその所有者だけ解除する。他機器が同じtargetを保持中なら解除しない。PunchやBlackoutを張り付かせない。
- action、toggle、momentary、absoluteを明示区別。scene launchを数値ParamDefに偽装しない。
- absoluteノブはpickupを初期値にする。現在の解決値を跨ぐ、または正規化差2/127以内で捕捉。
- endless encoderはrelative-two-complement / relative-binary-offsetを明示選択。自動推測しない。
- MIDI LearnはNote OffやClockを新しい割当として採らない。学習した入力で同時に本番actionを発火しない。
- デバイス名だけをIDにしない。port IDを優先し、再接続でIDが変わった場合はメーカー/名前を候補表示して再bindする。同名複数機器を勝手にまとめない。
- initは共有Promiseで冪等化し、attach/detachとdisposeの所有者をAppに一つ置く。Panelの表示切替や再mountでMIDI handlerを重複登録しない。

既存 `vj.midi.mappings` を最初の起動で読み、v2へ1回migrationする。旧deviceなしmappingは明示any-deviceとして保持。既存numeric値は対応する新targetへ、machine.patternはprimary machine/organism切替actionへ変換。layer対象は固定UUIDではなく選択primary layerへ解決し、対象ファミリーが非対応ならUIでinactive理由を表示。旧形式を継続書込する二重系統は残さない。migration成功後も旧データはバックアップとして一定期間保持し、runtimeでは読まない。

### 8.3 Transport

内部clockはperformance.nowベース。初期120 BPM、Tapは直近4〜8有効intervalのmedian、範囲40–240 BPM。Tapでbeat位相も合わせる。

外部MIDIは24 PPQN、Clock/Start/Continue/StopとSong Position Pointerを専用parserで扱う。SPPの1単位は6clock。リアルタイムmessageは1byteなので、現行の「3byte未満無視」より前に処理。同期入力portは1つ指定し、他機器のClockを混ぜない。

切替予約はbeat位置で持ち、次の境界を一度だけ消費する。境界ちょうどに到着したcommandは、そのフレームで未消費なら現在境界、消費済みなら次境界にする。clock停止中はquantized launchをPendingのまま保持し、Cut nowは使える。

外部clockが `max(500ms, 4×推定clock interval)` 以上来なければSync Lost。表示は継続し、拍予約と自動進行は止める。勝手に120 BPMへ飛ばない。Internalへ明示切替すれば再開。audio onsetからのBPM自動推定は今回必須にせず、帯域反応と拍同期を混同しない。

Startはbeat位置を0へ、Continueは保持位置から、Stopは拍位置を保持して停止。BPM手動変更は位相を保つ。Sync Lost後にclockだけが戻った場合、位相の正しさを推測せず「Resume sync待ち」とし、明示Resumeで保持位置から再開する。外部StartまたはSPP＋Continueなら指定位相で再同期する。失われた区間の予約を一斉発火させず、未実行の最新要求を再開後の次境界へ移す。同期LFOはStop/Sync Lostで止まり、秒基準LFOと音声反応は継続する。

音声停止時のevent寿命もここで固定する。現行 `src/audio/engine.ts:51-76,141-166` は停止後のupdateが早期returnするため、以前のonset/bandsが残る構造である。P06では停止時onset=false、source切替時のflux履歴reset、無入力時envelope減衰を実装し、古いonsetを繰り返し消費しない。onsetに単調eventIdを持たせ各deckが1回だけ消費する。Punchを音声resetと一緒に消さない。音声解析全体のAudioWorklet化や全フィルタ再設計は今回行わない。

## 9. 自動化の境界

### 9.1 Motion Assist

LFO/音声帯域/envelopeから連続parameterへmodulation。Sceneごとに保存。既存auto.machine/effects/cameraは初期routeテンプレートへ移す。Motion AssistのONだけでsceneやseedを変更しない。

### 9.2 Variation Assist

明示ON時のみ、ロックを守った構造変奏を指定bar間隔で作る。初期OFF。出力deckのgeometryを毎回同期再生成せず、非出力deckに候補を準備して通常のtransitionで適用する。両deck使用中なら延期。

### 9.3 Auto Director

setlistまたは指定タグ集合内だけでシーンを進める。初期OFF。設定はordered / weighted shuffle、dwellBars（初期16）、quantize、transition、cooldown。同じSceneの連続選択を避ける。候補が1件なら無意味な再launchはしない。

人のscene launch/crossfader入力でDirectorはpauseし、明示Resumeまで勝手に再開しない。ノブの直接操作は該当targetのholdだけに留め、Director全体は止めない。Variation AssistとDirectorを同時ONにする場合、Directorの次Scene予約を優先し、同境界のVariation要求は捨てる。

AUTOは音楽の盛り上がりを理解しているとは表示しない。今回の自動化は明示ルール、拍、音声特徴量に基づく。

## 10. 保存、素材、入出力

IndexedDBを使う。storesはprojects（文書）、assets（Blob＋metadata）、thumbnails（sceneId/revision/rendererVersionキー）、settings（MIDI v2/アプリ設定）。native APIの薄いrepositoryに留める。localStorageへ動画/base64を詰め込まない。

Draftは300ms debounceでrecovery領域へ保存、明示SaveでScene文書をtransaction更新する。dirtyと未保存エラーは消さない。再起動時に正式Sceneとrecoveryが異なれば復元/破棄を選べる。Scene削除とslot参照更新は同一transaction。素材は参照がなくなってから明示整理操作で削除し、誤って共有素材を消さない。

素材import初期制限: image最大20MB/一辺8192px、video最大250MB/1920×1080/120秒。ブラウザが実際にdecodeできる形式だけ受理する。拡張子だけで成功扱いしない。上限超過は変換したふりをせず理由を表示する。ブラウザquotaは事前estimateし、書込失敗時は元projectを保つ。

project exportは `.vj.zip`: `manifest.json` と `assets/<sha256>.<ext>`。ZIP入出力には `fflate` を追加する方針とし、巨大ファイルを丸ごと二重コピーしない。展開後合計1GB、最大2,000 entries、path traversal/重複名/サイズ超過を拒否。manifestを検証してからstaging importし、全素材の検証成功後にtransaction commit。失敗なら既存project不変。新規projectとしてimportするのを初期仕様とし、同名Sceneへの自動mergeはしない。

素材なしprojectはJSON単体でも入出力できる。素材ありJSONを入れる場合は欠損一覧を表示し、Readyにしない。外部URLのtexture、script、HTML、任意shaderをimport経由で実行しない。

内蔵presetはsourceのデータとしてreadonly配布し、編集時に新IDのユーザーSceneへ複製する。thumbnailは派生cacheであり文書の真実ではない。ライブラリ全体を起動時にGPUへloadしない。

project exportにはsetlistから参照する内蔵Sceneのsnapshotも含め、別バージョンのアプリに入れても同じpreset IDだけを頼りに見た目が変わらないようにする。device固有のMIDI bindingや音声デバイスはprojectに混ぜず、別settings JSONとして入出力する。

## 11. 実装タスクと依存関係

各タスクは、指定した完成条件を満たしてから次へ進む。途中段階を最終完成と呼ばない。以下の新規パスは提案であり、既存ファイルがあるという意味ではない。

### P01 — データ契約、registry、移行境界

対象: `src/scenes/types.ts`, `schema.ts`, `defaults.ts`, `src/control/params.ts`, `src/control/store.ts`。

- 6章の文書型、discriminated union、validatorを定義。
- 現行default→Sceneへの変換を実装。machine/organismの暗いクロームと現行camera/FX/HUDを保持。
- registryにscope、kind（continuous/integer/toggle/enum）、structural、modulatable、randomizableを追加。
- audio/recording等global値を切り分ける。現行scalar IDは意味が同じなら維持し、scene/layer scopeを加える。
- exported symbol変更前に全referencesを確認し、呼出元の移行一覧を作る。

完了条件: 既存defaultを保存可能Sceneへ変換→復元して同じ設定になる。不正な数値、参照、版を拒否。新旧2つの独立parameter registryを残さない。
依存: なし。

### P02 — ライブラリ、保存、単一シーンのCut

対象: `src/scenes/store.ts`, `repository.ts`, `commands.ts`, `src/ui/SceneLibrary.tsx`, `src/ui/Panel.tsx`。

- IndexedDB保存、Scene CRUD、stable ID、Draft、dirty、Undo/Redo、JSON入出力。
- 既存単一rendererをScene snapshotから駆動し、まずCutで保存/再呼出を成立させる。
- 単一のsetScene原子的更新を使い、各setParamを順に呼んで中間状態を描画しない。
- 使用中Sceneの削除は禁止する方式で固定。複製して編集する導線を設ける。
- 操作UIは既存パネルの上に最小ライブラリを追加し、後で捨てる別アプリを作らない。

完了条件: 異なる10Sceneを作成・切替・再起動して復元。切替でaudio/録画設定が変わらない。保存失敗はdirtyのまま。元Sceneを破壊せず複製編集可能。
依存: P01。

### P03 — デッキ内へ描画状態を閉じ込める

対象: `src/render/SceneRuntime.tsx`, `DeckContext.tsx`, `frameDriver.ts`, `src/machine/MachineObject.tsx`, `orientation.ts`, `KickBurst.tsx`, `EmpBeam.tsx`, `src/camera/CameraRig.tsx`, `src/effects/*`, `src/hud/*`, `src/App.tsx`。

- 現行effectiveValueをcontext由来のdeck resolverへ移行し、全consumerを更新。
- module-globalなmutable状態をdeck/layerへ移す。共有immutable cacheの所有者とdisposeを固定。
- audio入力は1回、PunchやHUD等の出力依存状態はdeckごとにする。
- mutableな粒子geometry、primaryLayerId、tracking、局所camera RNGを分離する。OrbitControlsはfocus deckだけに接続し、両cameraをmakeDefaultにしない。HUDのTextureはJSON.stringifyされるconstructor propsへ流さずuniformへ明示注入する。
- 描画順序を7.2へ統一。まず単独Sceneで旧表示を維持。
- 同一rendererで2Sceneを描画する検証を行い、quality別budgetを実測・記録。

完了条件: Aの回転/Punch/HUD/FXを変更してもBが変わらない。片側unloadで他側が欠けない。Machine/Organismの旧表現と録画中HUDを保持。
依存: P02。

### P04 — 世界編集と新しい描画モジュール

対象: `src/visuals/registry.ts`, `ObjectLayer.tsx`, `Primitives.tsx`, `Swarm.tsx`, `Ribbons.tsx`, `src/backgrounds/*`, `src/ui/WorldEditor.tsx`, `src/machine/generate.ts`, `MachineObject.tsx`。

- 4章の最大3層、5ファミリー、6背景、素材、palette、lightingを実装。
- 現行hardcoded色/質感/照明をdefault presetへ移す。既存generatorの形状規則は不用意に変更しない。
- machine/organismのpart選択重みは許可候補が空にならないようvalidate。
- structural変更の再生成、連続値のruntime更新を分離。
- UIとregistryのrange/stepを一元化。

完了条件: 同じseedでも素材/背景/レイヤー構成によって明確に異なる世界を作れる。5種×6背景の組合せを目視確認。全layer非表示でも背景だけのSceneが成立する。
依存: P03。

### P05 — ランダム変奏と候補比較

対象: `src/scenes/randomize.ts`, `history.ts`, `src/ui/VariationTray.tsx`, `src/lib/random.ts`。

- Variation/Remix/New world、領域/target lock、強度、許可範囲、domain分割PRNG。
- 8候補の生成・順次thumbnail・cancel・別Scene保存。
- 作業単位ごとUndo/Redo。連続slider dragは1history entry。

完了条件: 同seed/版で同じ文書。ロックした色/主役/背景は変わらない。全lock時はno-op。Undoで変奏前を完全復元。候補作成中もProgramを維持。
依存: P04。

### P06 — Transportと共通command

対象: `src/control/commands.ts`, `transport.ts`, `src/control/keyboard.ts`, `src/midi/mapping.ts`, `src/audio/frame.ts`。

- dispatch、内部clock、Tap、拍/bar境界、MIDI realtime parser。
- `src/audio/engine.ts`, `features.ts`, `frame.ts` の停止/切替resetとeventIdを接続する。onset直後のstopで再消費しないことを確認し、30/60fpsの反応差は計測して既存のフレーム依存と新規退行を区別する。
- keyboardを共通commandへ移行。文字入力時のguard、repeat抑制、blur時momentary解除。
- 数字1–9はPerformではcurrent bankのslot 1–9へ切替。旧seed選択はBuildのseed preset UIへ移し、同キーに2機能を残さない。P/R等はBuildまたは明示focus対象へ限定。

完了条件: 注入clockで1beat/1bar/4bars予約が各1回だけ発火。Stop/Continue/SPP/Sync Lostが仕様通り。音声onsetなしでもTap/clockで切替可能。
依存: P01。P04/P05と並行可能だが同じregistry編集を重ねない。

### P07 — 2デッキ合成と切替state machine

対象: `src/render/DeckRenderer.tsx`, `ProgramCompositor.tsx`, `src/performance/store.ts`, `transitions.ts`, `src/ui/Panel.tsx`, `src/recorder.ts`, `src/App.tsx`。

- loading/ready/error、pending request token、A/B mix、Cut/Crossfade/Dip。
- 5.4の連打、中間fader、手動引継ぎ、遅延Ready、取消を実装。
- scene別FXのoffscreen renderと最終色変換を統合。
- canvasの明示参照を録画へ渡す。Blackoutを最終合成。

完了条件: A/B異なる背景/カメラ/FXで切替。未ReadyでProgramが落ちない。連打しても最新pendingが最後に出る。mix 0/1で明度が変わらず、録画にtransitionとHUDが入る。
依存: P03、P06。

### P08 — 演奏画面、バンク、MIDI v2

対象: `src/ui/PerformancePanel.tsx`, `SceneGrid.tsx`, `MacroControls.tsx`, `MidiMappingEditor.tsx`, `src/midi/midi.ts`, `mapping.ts`, `src/control/keyboard.ts`, `src/index.css`。

- Build/Perform切替、16×16bank、Direct Launch/Cue Only、名前/Ready/pending表示。
- action/parameter/macroを学習できるmapping v2、pickup、relative encoder、device binding。
- legacy migration、export/import UI、無効割当の理由表示。
- sceneのmacro mapping editorとfocusDeck。

完了条件: note padでlaunch、CCでfader/マクロ、別bankの同pad、note releaseで二重発火しない。手動faderでDirector/自動transitionを奪える。再接続と再起動で割当復元。
依存: P02、P06、P07。

### P09 — 自動演出を分割し手動操作を保護

対象: `src/control/auto.ts`, `modulation.ts`, `src/performance/director.ts`, `src/ui/AutomationEditor.tsx`。

- Motion / Variation / Directorを別switchにする。
- mod route、manual hold/latch、復帰補間、構造値の変調禁止。
- Directorの集合/順序/重み/dwell/cooldown、手動pause/resume。
- 旧16onset seed再生成を廃止し、新Variation Assistへ移行。二重自動化を残さない。

完了条件: AUTO中にノブを操作すると指定targetは手動に追従し、release後に滑らかに復帰。色lockを守る。手動launch後に勝手なscene切替が起きない。
依存: P05、P06、P08。

### P10 — ユーザー素材と完全project入出力

対象: `src/assets/repository.ts`, `import.ts`, `src/scenes/archive.ts`, `src/backgrounds/MediaBackground.tsx`, `src/ui/AssetBrowser.tsx`, `package.json`。

- ローカルimage/videoのdecode検証、blob保存、asset参照、再生許可UI。
- SHA-256重複排除、object URL寿命、動画停止/unload、参照チェック。
- fflateによるZIP export/import、staging、quota/形式/zip容量制限。

完了条件: ユーザー画像/動画入りprojectをexport→別の空DBへimport→同じSceneを表示。素材欠損/codec不対応/容量不足で既存projectを壊さない。video音声が解析へ混入しない。
依存: P02、P04、P07。

### P11 — 64プリセット、ライブラリ負荷、本番通し確認

対象: `src/presets/worlds.ts`, `scenes.ts`, `src/scenes/thumbnails.ts`, Library UI、README。

- 8世界観×8役割を作成し、全64Sceneをcontact sheetと実表示で確認。
- 1,000Sceneのロード/検索/スクロールを実測。サムネイルの再生成はrevision変更時のみ。
- 長時間切替、録画、MIDI、media、error経路を12章に従って通し確認。
- READMEにBuild/Perform、MIDI、保存容量、素材制限、同期/切替、旧ショートカット変更を記載。

完了条件: 12章の必須シナリオを満たす。採用qualityと性能実測を記録。未対応hardware環境は未検証として明記。
依存: P05、P08、P09、P10。

### 実装順序と並行境界

主線: P01 → P02 → P03 → P04 → P05 → P08 → P09 → P11。P08には別枝P06 → P07の完了も必要で、P07にはP03が必要。P11にはP10の完了も必要。
P06はP01後に独立着手できる。P07はP03/P06後、P10はP02/P04/P07後に着手できる。

複数担当なら、registry/typesとApp/frame driverの統合責任者を1人にする。P04の新visual/background群はregistry契約確定後に分担可能。P08のMIDIとUIはcommand契約確定後に分担可能。別担当が同時にstoreの意味を変えない。

## 12. 受け入れ検証

### 維持する自動テスト

既存generator/flatten/convulsion、control、MIDI、audio、HUD、effect pass、recorderのテストは、変わった契約に追従させる。単なる文字列や実装の配線を固定するテストは追加しない。

新規で残す価値がある境界は次。

1. schemaの非有限値/無効参照/未対応versionとmigration。
2. randomizationの決定性、lock不変、all-lock no-op、Undo復元。
3. Scene切替の原子性とglobal audio/recording設定不変。
4. transitionのlatest-pending、未Ready延期、手動引継ぎ、端点のload制約。
5. beat境界、24PPQN、Stop/Continue/SPP、clock途絶。
6. MIDI press/release、CC edge、pickup、relative、旧mapping移行。
7. manual hold/latchとAUTO復帰、Director pause。
8. import失敗の原子性、quotaエラー、asset参照整合、archiveサイズ制限。
9. 音声停止直後のonset再消費防止、source切替のflux reset、複数入力momentaryの所有権。

clock、乱数、storage失敗は注入可能にする。実時間sleepや実デバイス依存をunit testへ入れない。

### 必須の実行シナリオ

| ID | 操作 | 合格条件 |
|---|---|---|
| V01 | 現行Machine/Organismをdefaultとして表示 | 形、反応、クローム、Punch、HUDの意図しない退行なし |
| V02 | 同seedで3つの別の世界を編集 | 形だけでなく背景/質感/構図で明確に区別でき、再起動で復元 |
| V03 | paletteと主役をlockして8変奏生成 | ロック不変、背景/運動は変化、元Sceneは不変 |
| V04 | 1,000Sceneを保存・検索・bank配置 | 操作不能にならず、GPUは最大2deck。実測時間を記録 |
| V05 | 準備済みCut/Crossfade/Dipを各10回 | 意図しない黒フレームなし、同じcamera/FXへ混線しない |
| V06 | 読込中のCue、transition中のpad連打 | 現Program維持、最新pendingが最後に正しく出る |
| V07 | MIDI pad/CC/faderとbank切替 | note-offで再launchしない、値飛びなし、対象bankが正しい |
| V08 | AUTO中に直接ノブとscene launch | ノブは手動優先、Director停止、明示Resumeまで待機 |
| V09 | Tap/外部Clock/停止/抜線/再接続 | 予約境界と表示が一致、途絶時に暴走しない |
| V10 | 動画背景＋A/B transition＋HUDを録画 | Programと録画内容が一致、音源は既存audio入力のみ |
| V11 | 素材込みexport/import、壊れたZIP import | 正常版は復元、不正版で既存project不変 |
| V12 | 内蔵64Sceneを順番に表示 | 少なくとも8世界観が見分けられ、役割差がseed以外に存在 |
| V13 | 500回切替/30分演奏/resize | warm-up後もgeometry/texture数が単調増加しない、記録中断なし |
| V14 | マイク/MIDI不許可、video再生拒否、quota不足 | 原因を表示し、利用可能な描画/編集/保存を継続 |

P11の最終統合時に `npm test`、`npm run build`、`npm run lint` を1回ずつ実行。UIは実ブラウザで操作して確認し、重要なV02/V05/V08/V10の画像/動画を残す。実機MIDIがなければparser/dispatchまでの検証と実機未検証を区別し、実機で動いたと報告しない。

性能測定はブラウザ、GPU、解像度、DPR、Scene、録画有無、p50/p95 frame time、最長stallを併記。平均FPSだけで「高速」と判断しない。想定機材で目標に届かなければ品質budgetを調整し、低品質を無断でSceneへ保存しない。

## 13. 設計上のリスクと判断

- **設定項目が多すぎる**: 最初はworld preset＋8macro＋Variationを見せ、詳細はBuildへ分離する。
- **ランダムで見た目が破綻する**: 型/rangeだけでなくstyle別候補、palette、構造budget、lockで制約。見た目の良さを数値validatorだけで保証しない。
- **2deckが重い**: 最初にP03で検証。全Scene常駐、8候補ライブ表示、録画中の大量thumbnail生成を禁止。
- **singleton混線**: storeだけでなくorientation、HUD canvas、tracking、wire material、Punch出力も所有権を移す。
- **シーン保存と本番値が混ざる**: Scene/Draft/runtimeを分離。live操作は明示Save/Capture以外で永続化しない。
- **カメラ/FXまで数値補間して破綻する**: 完成画像をcrossfade。異なる構造のモーフは今回行わない。
- **大量presetが似る**: seedを変えただけの増量をしない。世界観と演奏上の役割の両方を目視検収。
- **端末依存**: Web MIDI、video codec、GPU、IndexedDB容量には環境差がある。未対応時の説明と代替操作を提供。

## 14. 次の実装担当へ

まず本書のP01/P02を実装し、「作った世界を保存して切り替えられる」最短の縦方向の体験を成立させる。その後P03で2deck独立性を確認してから表現を拡張する。先に64個の見た目を増やし、後で状態分離する順番にはしない。

開始時に現行ソースとこの文書の差分を確認する。ここで挙げた行番号は調査時点の参照位置であり固定APIではない。既に変更されている部分を古い設計へ戻さない。タスクごとに変更ファイル、満たした受け入れ条件、実行した検証、未検証hardwareを記録する。

本計画は、特定モデルの暗黙の判断に頼らず、保存対象、手動とAUTOの優先度、切替中の連打、読み込み失敗、GPU資源の寿命まで揃えるためのもの。UIの細かい余白や色まで固定する文書ではないが、上記の振る舞いを無断で簡略化して完了扱いにしない。
