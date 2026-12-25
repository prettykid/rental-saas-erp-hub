# Rental SaaS ERP Hub 仕様書（草案）

顧客企業ごとに異なるERPから届く**商品情報と取引情報を、レンタル業向けSaaSの共通の形にまとめて管理する**方法を確かめるPoCです。

## 1. 目的

本PoCで示すのは次の2つです。

1. **ERPごとに違うデータを、1つの形にまとめて管理できること。** 形式やコードが違っても同じ画面で扱え、再送や取り込みの失敗にも対応できます。
2. **顧客ごとに違う画面を、同じコードで出せること。** メニュー、ボタン、状態の表示名、権限は設定で決めます。

違いは次の2か所に置きます。

| 違いの種類 | 置き場所 | 例 |
| --- | --- | --- |
| データの形式 | アダプター | 項目名、文字コード、明細の持ち方 |
| 画面と権限 | テナント設定ファイル（JSON） | メニュー、表示名、権限の割り当て、機能の有無 |

## 2. 前提と範囲

- 顧客ごとにサーバーとDBを分けます。1つの配置は1社と1つのERPだけを担当し、テーブルに `tenant_id` は持たせません。
- データは **ERP → SaaS の一方向**です。SaaSで取り込んだ商品と取引は編集できません。正しい値はERPが持ちます。
- 会社、ERP、データはすべて架空です。全社が同じコードと同じコンテナイメージを使います。

更新日時はミリ秒までを扱います。それより細かい値は、切り捨てると新旧を誤るため受け付けません。

| 会社 | 連携方法 | 形式の特徴 |
| --- | --- | --- |
| company-a | ERPがAPIへ送信 | JSON、UTF-8、日時はタイムゾーン付きISO 8601、取引の中に明細を入れ子で持つ |
| company-b | 担当者がCSVをアップロード | Shift_JIS、日本語の列名、日時はJSTでタイムゾーンなし、明細1行ごとに取引の項目を繰り返す |

**作るもの:** データの受信、原本の保管、変換と検証、コードの対応表、エラーの確認と再処理、商品と取引の検索、テナント設定による画面と権限の切り替え。

**デモ用の初期化:** `初期データに戻す` で、受信データ、商品、取引、追加した対応を消し、サンプルを通常の受信と同じ流れで登録し直します。利用者は残します。`取り込み` の画面には、デモモードのときだけ試し方を表示します（CSVの会社はサンプルファイルの取り込みとダウンロード、APIの会社はcurlのコマンド）。サンプルには、そのまま再処理できる失敗（商品より先に届いた取引）と、対応表の追加が必要な失敗を1件ずつ含めます。`DEMO_MODE=true` の配置だけで使え、`demo:reset` の権限が必要です。初回の起動でも同じ状態にします。

**作らないもの:** ERPへの送信、商品と取引の編集、レンタルの申請と承認、在庫管理、ログイン、設定の管理画面、クラウドへのデプロイ、AI機能。

## 3. 取り込みの流れ

```text
受信（API / CSV） → 原本を保存 → アダプターで共通の形へ → コードの対応 → 検証 → 反映
                        │                                      │          │
                        │                                      └──────────┴─→ failed
                        └─ 原本は変更しない
```

受信時は、原本を1件ずつに分けて `種類`、`external_id`、`source_updated_at` を読み取り、バッチと全件を1つのトランザクションで保存してから `202` を返します。保存に失敗した場合や、この3項目が読めない件がある場合は、全体を受け付けません。

変換から反映までは、配置ごとに1つのワーカーが1件ずつ順に処理します。同じデータを並行して反映することはありません。

| 状態 | 意味 | 次の動き |
| --- | --- | --- |
| `received` | 保存した。未処理 | ワーカーが処理する |
| `applied` | 反映した | なし |
| `skipped` | 反映済みの内容と同じか、より古い | なし |
| `failed` | 変換か検証に失敗した | 担当者が原因を解決して再処理する |

### 取り込みの単位

- 商品は1件、取引は明細を含めた1件を単位にします。取引の明細が1行でも失敗した場合、その取引は反映しません。
- 1回の送信やファイルに失敗した件があっても、ほかの件は反映します。
- ファイル自体が読めない場合（文字コード、列の不足）は、ファイル全体を受け付けません。
- CSVで、同じ取引番号の行の更新日時が違う場合も、ファイル全体を受け付けません。どの版かを決められないためです。
- 取引本体の更新と明細の置き換えは、1つのトランザクションで行います。失敗した場合は前の版が残ります。

### 再送と順序

各データは `種類`、ERP側の `external_id`、ERP側の `source_updated_at` を持ちます。

| 届いたデータ | 扱い |
| --- | --- |
| 反映済みより新しい | 上書きする。取引の明細はすべて置き換える |
| 反映済みより古い | `skipped`。新しい値を古い値で上書きしない |
| 日時も内容も同じ | `skipped` |
| 日時は同じで内容が違う | `failed`。どちらが正しいか判断できないため |

内容の比較には、アダプターが共通の形にした値（コード対応前）のハッシュを使います。比較の相手は、反映済みの行が `record_id` で指す受信データです。項目の並び順などの違いは、内容の違いとして扱いません。

- データがないことは削除を意味しません。取り消しと取扱終了は、状態の値としてERPから届きます。
- 取引がまだ届いていない商品を参照する場合は `failed` にします。仮の商品は作りません。商品が届いた後に再処理します。

## 4. 共通の形

| 種類 | 項目 |
| --- | --- |
| 商品 | external_id, name, category, unit, daily_rate, active, source_updated_at |
| 取引 | external_id, customer_code, customer_name, status, start_date, end_date, lines, source_updated_at |
| 明細 | line_no, product_external_id, quantity, unit_price |

- 金額は税抜きの円の整数です。日時はUTCで保存し、画面ではJSTで表示します。
- 取引の状態は `ordered`（受注）、`shipped`（出荷済み）、`returned`（返却済み）、`canceled`（取消）です。
- 数量は1以上、単価と日額は0以上、終了日は開始日以降とします。

### コードの対応表

カテゴリー、単位、取引の状態は、ERPごとにコードが違います（例: 状態 `10` → `ordered`）。

- 対応表はDBに持ち、初期値をサンプルデータで登録します。
- 対応がないコードは推測せず `failed` にし、足りないコードを表示します。
- 担当者が画面で対応を追加すると、そのコードで失敗した件をまとめて再処理できます。
- 追加した対応は、以後の取り込みに使います。反映済みの値は変えません。

### 失敗の解決方法

| 原因 | 解決方法 |
| --- | --- |
| 対応がないコード | 対応表に追加して再処理 |
| 値が不正（数量が0など） | ERPで直して再送、またはCSVを再アップロード。原本は画面で編集しない |
| 日時が同じで内容が違う | ERPで日時を更新して再送 |
| 参照する商品がない | 商品の到着後に再処理 |

新しい版が反映された場合、同じ `external_id` の古い失敗は「解決済み」として一覧から外します。

## 5. アダプター

コアは `ErpAdapter` インターフェースだけに依存します。起動時に、テナント設定の `erp.provider` に対応する実装を1つ選びます（NestJSの `useFactory`）。

| provider | 実装 | 役割 |
| --- | --- | --- |
| `json-api` | `JsonApiAdapter` | 受け取ったJSONを1件ずつに分け、共通の形へ変換する |
| `csv-file` | `CsvFileAdapter` | CSVを読み、取引ごとに明細をまとめ、共通の形へ変換する |

アダプターは形式の変換だけを行います。コードの対応、検証、反映はコアが行います。選ばれていない方式の受信口は `404` を返します。

## 6. テナント設定と権限

```json
{
  "tenantId": "company-a",
  "displayName": "A社（架空）",
  "primaryColor": "indigo",
  "erp": { "provider": "json-api" },
  "menu": ["products", "transactions", "imports", "mappings"],
  "statusLabels": { "ordered": "受注", "shipped": "出荷済み", "returned": "返却済み", "canceled": "取消" },
  "features": { "showAmount": true },
  "roles": {
    "viewer": ["data:read"],
    "operator": ["data:read", "import:upload", "record:reprocess", "mapping:edit", "demo:reset"]
  }
}
```

- 共通の既定値にテナントのファイルを重ねます。オブジェクトは項目ごとに上書きし、配列は全体を置き換えます。
- 起動時に検証し、未知の項目、`provider`、権限がある場合は起動を中止します。
- 配置ごとに自社の設定ファイルだけを渡します。変更は差し替えと再起動で反映し、ビルドは不要です。
- ERPからの受信には、配置ごとのAPIキーを環境変数で設定します。
- 画面の操作は、架空の利用者を選んで `X-Demo-User` ヘッダーで送ります。**これは認証ではありません。** 権限の検査はサーバーで行います。

## 7. 画面

| パス | 画面 | 主な要素 |
| --- | --- | --- |
| `/products` | 商品一覧 | 検索、カテゴリー、日額、取扱状況 |
| `/transactions` | 取引一覧・詳細 | 検索、状態、期間、明細、元の受信データ |
| `/imports` | 取り込み状況 | 状態ごとの件数、失敗の理由、原本、再処理、CSVのアップロード |
| `/mappings` | コードの対応表 | 一覧と追加 |

### 会社ごとの違い

| 項目 | company-a | company-b |
| --- | --- | --- |
| 基本の色 | 藍色（`indigo`） | 橙色（`orange`） |
| メニューの順 | 商品、取引、取り込み、対応表 | 取引、商品、取り込み、対応表 |
| CSVのアップロード | 表示しない | 表示する |
| 状態の表示名 | 受注、出荷済み、返却済み、取消 | 受付、貸出中、返却完了、キャンセル |
| 金額の表示 | する | しない |
| 役割 | viewer、operator | cs（CS担当）、admin（管理者） |
| 再処理と対応の追加 | operator | admin |
| CSVのアップロードができる役割 | なし | cs、admin |

権限のないボタンとメニューは表示しません。

## 8. 構成

```text
ERP（模擬） → NestJS 12 ─ アダプター ─ core（対応・検証・反映） ─ Prisma 7.10 ─ PostgreSQL 18
                  │ /api
             Vue 3 + Vite + Pinia
```

```text
backend/src/
  core/             共通の形、対応、検証、反映
  integrations/erp/ 受信口、アダプター
  tenants/          設定の読み込みと検証、bootstrap
  auth/             権限とAPIキーの検査
tenants/            default.json、company-a.json、company-b.json
samples/            模擬ERPの送信スクリプト、サンプルCSV
frontend/src/       画面
```

`docker compose up` で会社ごとのAPI、DB、画面を起動します。画面は A社が http://localhost:3100 、B社が http://localhost:3101 です。

## 9. データモデル

| テーブル | 主なカラム |
| --- | --- |
| `inbound_batches` | source（api / csv）, file_name, raw_body, received_at |
| `inbound_records` | batch_id, type, external_id, source_updated_at, raw, content_hash, status, error_code, error_detail, processed_at, resolved_at |
| `products` | external_id（一意）, name, category, unit, daily_rate, active, source_updated_at, record_id |
| `transactions` | external_id（一意）, customer_code, customer_name, status, start_date, end_date, source_updated_at, record_id |
| `transaction_lines` | transaction_id, line_no, product_id, quantity, unit_price |
| `code_mappings` | kind, source_code, standard_code（kindとsource_codeで一意） |
| `users` | name, role |

## 10. API

| メソッドとパス | 機能 | 認可 |
| --- | --- | --- |
| `POST /api/ingest/products`, `POST /api/ingest/transactions` | ERPからの受信（`json-api`） | APIキー |
| `POST /api/imports/csv` | CSVのアップロード（`csv-file`） | `import:upload` |
| `GET /api/imports` | 取り込み状況 | `data:read` |
| `POST /api/imports/reprocess` | 指定した失敗を再処理 | `record:reprocess` |
| `GET /api/products`, `GET /api/transactions`, `GET /api/transactions/:id` | 検索と詳細 | `data:read` |
| `GET /api/mappings` | 対応表 | `data:read` |
| `POST /api/demo/reset` | 初期データに戻す（`DEMO_MODE=true` のみ） | `demo:reset` |
| `POST /api/mappings` | 対応の追加 | `mapping:edit` |
| `GET /api/bootstrap`, `GET /api/demo-users`, `GET /api/health` | 画面の設定、利用者、稼働確認 | なし |

エラーは `{"error":{"code":"...","message":"..."}}` の形式で返します。

## 11. 作業と完了条件

| 順序 | 作業 | 完了条件 |
| --- | --- | --- |
| T1 | 骨組み、Docker、DB、company-aのJSON受信から反映まで | 送った商品と取引がDBに反映される |
| T2 | 再送と順序、失敗の記録、対応表、再処理 | 再送で件数が増えず、失敗を解決できる |
| T3 | テナント設定、権限、画面 | 不正な設定で起動が中止され、権限のない操作が `403` になる |
| T4 | company-b（設定、CSVアダプター）、README | 2社の入力と画面の違いを並べて確認できる |

### 確かめること

- 同じデータを2回送っても、件数が増えない。
- 新しい版の後に古い版を送っても、値が戻らない。
- 対応表に追加すると、未知のコードで失敗した件を反映できる。
- 2社で、メニュー、ボタン、表示名、権限が設定どおりに違う。
