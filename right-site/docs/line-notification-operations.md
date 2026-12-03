# LINE 原稿通知の設定・確認

LINE 通知は、DB の非公開 outbox から現在の原稿と登録済み本人の ID を取得します。呼び出し元が宛先・本文・承認結果を指定することはできません。通知処理は公開処理を実行しません。

## サーバー側の設定

Supabase Edge の `line-notify` に次を設定します。すべてサーバー専用です。

| 設定名 | 用途 |
| --- | --- |
| `BLOG_NOTIFY_SECRET` | 32 文字以上のランダムな秘密値。通知呼び出し専用。空白を含めない |
| `LINE_CHANNEL_ACCESS_TOKEN` | 対象の公式アカウントの Messaging API アクセストークン |
| `LINE_APPROVAL_SECRET` | 32 文字以上のランダムな秘密値。`line-webhook` と同じ値 |
| `BLOG_SITE_URL` | 任意。管理画面ボタンの HTTPS サイト URL |
| `SUPABASE_URL` | 対象プロジェクト URL。通常は Edge の既定値 |
| `SUPABASE_SERVICE_ROLE_KEY` または `SUPABASE_SECRET_KEYS` | DB RPC 用のサーバーキー。通常は Edge の既定値。新形式は `default` キーを利用 |

Supabase Vault に、`BLOG_NOTIFY_SECRET` と同じ値を **`right_blog_notify_secret`** という名前で 1 件だけ登録します。ダッシュボード等の秘密値入力欄を使い、リポジトリ・SQL 履歴・ブラウザ配布用環境変数に記載しません。

`line-notify` は Supabase JWT 検証を無効にして配置し、関数自身が `Authorization: Bearer <BLOG_NOTIFY_SECRET>` を検証します。秘密値なしの公開呼び出しは拒否します。`line-webhook` は別途 LINE チャネルシークレットによる raw body の署名検証が必要です。

## DB からの自動起動

1. `database/blog.sql` の後に `database/blog-notification-dispatch.sql` を適用します。初期状態は無効で、適用だけでは HTTP 要求や cron ジョブを作りません。
2. 対象 Supabase プロジェクトに `pg_net` を導入します。定期的な再試行を使う場合は `pg_cron` も導入します。今回の読み取り調査では Vault のみ導入済みでした。
3. LINE の設定、関数の配置、Vault の登録を完了し、管理画面から発行した短期登録コードで本人の LINE を登録します。
4. サービス権限で `select public.configure_blog_notification_dispatch(true, true);` を実行します。本人登録、Vault 秘密値、必要な拡張機能が不足していれば有効化できません。
5. すでに保留原稿がある場合は `select public.wake_blog_notifications();` で通知を起動できます。設定確認のために実行すると実際に通知するので、送信してよい原稿があるときだけ行います。

明示的な確認依頼で outbox が作成されると、トリガーが固定の `line-notify` URL を起動します。登録が先に済んでいない場合は outbox を残し、本人登録の完了時に起動します。専用 cron は 5 分おきに再試行が必要な outbox を確認します。拡張機能・秘密値・宛先が不足していれば通知せず保留します。

`configure_blog_notification_dispatch(false, false)` は自動起動を停止し、この機能の専用 cron だけを解除します。他の cron ジョブを操作しません。再試行を無効にしたまま有効化した場合、通信失敗後の再送にはサービス権限の wake が必要です。

## 再試行と承認

- 原稿の全文・出典を切り捨てず、LINE の文字数と 1 要求あたり 5 メッセージの上限に合わせて分割します。最後のカードに「OK」「修正」「見送り」を表示します。
- outbox UUID を最初の LINE 再試行キーとして保持します。後続の分割要求には同じ UUID から決まるキーを使います。途中で失敗しても既受理の要求を同じキーで再試行します。
- LINE の HTTP 200 は API の受理です。本人の閲覧や配達の保証とは区別します。409 は既受理を示すヘッダーがある場合だけ受理済みと扱います。
- 各操作の postback は原稿 ID・版・内容ハッシュ・操作の HMAC 署名に結び付きます。保存で本文が変わった原稿には新しい版の承認が必要です。
- 送信中に本人が承認した場合や原稿が変更された場合、古い通知の完了処理から公開・却下状態を戻しません。
- 診断には固定エラーコードだけを残し、トークン、LINE の応答本文、原稿本文をエラーログに書きません。

## ローカル検証

```sh
node --experimental-transform-types --test supabase/functions/line-notify/line-notify.test.mjs
```

この試験は fetch をすべて置き換え、実際の LINE・Supabase へ送信しません。20 件で認証拒否、本文・宛先の差し替え拒否、文字の保存、分割、署名付き操作、再試行、途中失敗、古い版の完了、秘密値を出さない診断を検証します。

DB の試験はサービス権限のトランザクション内で `set local blog.suppress_dispatch = 'on';` を設定し、ロールバックします。公開利用者によるこの設定では通知停止の特権を得られません。実送信の確認は、本人登録と鍵の設定が完了した後、明示したテスト原稿で別途行います。
