# Rental SaaS ERP Hub

顧客企業ごとに異なるERPから届く商品情報と取引情報を、レンタル業向けSaaSの共通の形にまとめて管理するPoCです。

次の2つを示します。

1. **ERPごとに違うデータを、1つの形にまとめて管理できること**
2. **顧客ごとに違う画面を、同じコードで出せること**

会社、ERP、データはすべて架空です。

| A社（JSONをAPIで受信） | B社（Shift_JISのCSVをアップロード） |
| --- | --- |
| ![A社の取引一覧](docs/images/company-a-transactions.png) | ![B社の取引一覧](docs/images/company-b-transactions.png) |
| ![A社の商品一覧](docs/images/company-a-products.png) | ![B社の商品一覧](docs/images/company-b-products.png) |

## 起動

必要なものはDocker Desktopだけです。

```bash
git clone https://github.com/prettykid/rental-saas-erp-hub.git
cd rental-saas-erp-hub
docker compose up --build -d --wait
```

- A社: http://localhost:3100
- B社: http://localhost:3101

停止は `docker compose down` です（データも消す場合は `docker compose down -v`）。

## 5分で試す

1. **A社にデータを送る:** `./samples/send.sh` を実行すると、模擬ERPの代わりに商品と取引を送ります。
2. **B社にデータを取り込む:** B社の `取り込み` で、`samples/company-b/products.csv`（種類は `商品`）、`transactions.csv`（種類は `取引`）の順にアップロードします。
3. **同じデータをもう一度取り込む:** 件数は増えず、`対象外（同じか古い）` になります。
4. **知らないコードを解決する:** 次を実行すると、カテゴリー `C99` の対応がないため失敗します。A社の `対応表` で `C99` を追加し、`取り込み` で失敗した件を選んで `再処理` します。

   ```bash
   curl -X POST http://localhost:3100/api/ingest/products \
     -H 'content-type: application/json' -H 'x-api-key: local-demo-key' \
     -d '{"items":[{"itemCode":"A-NEW-01","itemName":"投光器","categoryCode":"C99","unitCode":"EA","dailyRate":900,"available":true,"updatedAt":"2026-12-20T09:00:00+09:00"}]}'
   ```

5. **権限を切り替える:** 左下の利用者を変えると、使えるボタンが変わります。

## データの扱い

```text
受信（API / CSV） → 原本を保存 → アダプターで共通の形へ → コードの対応 → 検証 → 反映
```

- **原本を残す:** 受信した内容を保存してから処理するため、失敗しても後で再処理できます。
- **ERPの更新日時で新旧を決める:** 届いた順では決めません。古いデータは、後から届いても値を戻しません。
- **推測しない:** 対応がないコードや、日時が同じで内容が違うデータは、失敗にして人が確認します。
- **取引は明細ごとまとめて反映する:** 1行でも失敗した取引は反映しません。

## 会社ごとの違い

違いは、アダプター（データの形式）とテナント設定（画面と権限）に置きます。

| 項目 | A社 | B社 |
| --- | --- | --- |
| 連携方法 | JSONをAPIで受信 | CSVをアップロード |
| 基本の色 | 藍色 | 橙色 |
| メニューの順 | 商品、取引 | 取引、商品 |
| 状態の表示名 | 受注、出荷済み | 受付、貸出中 |
| 金額の表示 | する | しない |
| 再処理と対応の追加 | operator | manager |

設定は [tenants/](tenants/) にあります。起動時に検証し、未知の項目があれば起動を中止します。2社は同じコンテナイメージを使います。

## 構成

| 部分 | 技術 |
| --- | --- |
| 画面 | Vue 3、TypeScript、Pinia、Nuxt UI |
| API | NestJS 12、TypeScript、Prisma 7 |
| DB | PostgreSQL 18（会社ごとに別） |

```text
backend/src/
  core/             共通の形、コードの対応、検証、反映
  integrations/erp/ 受信口、アダプター
  tenants/          設定の読み込みと検証
  auth/             権限とAPIキーの検査
frontend/src/       画面
tenants/            テナント設定
samples/            サンプルデータ
```

## テスト

```bash
docker compose run --rm --build test
```

専用のDB（`erp_test`）を使うため、画面のデータは変わりません。

## できないこと

- ログインはありません。利用者の選択は認証ではありません。
- 金額の非表示は画面の設定で、APIの応答には金額が含まれます。
- ERPへの送信、商品と取引の編集、レンタルの申請と承認はありません。
- 実在するERPの仕様には対応していません。形式の違いを示すための架空のものです。
- 一覧は200件まで表示します。
- ワーカーは配置ごとに1つの前提です。

## 開発の進め方

実装にはClaude Codeを、レビューにはCodexを、企画時の調査にはAntigravityも使いました。作るものと範囲は開発者が判断し、作業を4つに分けて、1つずつ動作を確認しながら進めました。

- [仕様書](docs/spec.md)
- [設計の記録](docs/decisions.md)
