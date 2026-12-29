# CLAUDE.md

Google Apps Script(GAS)のスクリプトを管理するリポジトリ。

## 現状

スクリプトはリポジトリ直下に `.gs` ファイルとして置く。

- `summary_dashboard.gs`:「売上データ」シートを月ごとに集計し、「月次サマリー」シートに表と棒グラフを出力する。スプレッドシートに紐づいたスクリプトとして使う。入口は `runDashboard`(集計)と `setDailyTrigger`(毎朝9時のトリガー登録)。

開発ツール(claspなど)とテスト方法は未決定。決まったらこのファイルに追記すること。

## GASの実行環境

コードはNode.jsやブラウザではなく、Googleのサーバー上のV8ランタイムで動く。

- `import` / `export` / `require` は使えない。同じプロジェクト内の全ファイルが1つのグローバルスコープを共有するため、ファイルをまたぐ関数名・定数名の重複に注意する。
- `fetch`、`setTimeout`、`fs` などは使えない。HTTP通信は `UrlFetchApp`、待機は `Utilities.sleep` を使う。
- 1回の実行時間には上限(通常6分)がある。大量データは分割し、途中から再開できるようにする。
- トリガー、メニュー、`google.script.run` からは関数名で呼ばれる。関数名を変えるときは呼び出し元も確認する。
- 末尾が `_` の関数は非公開になり、エディタの実行メニューや `google.script.run` から呼べない。内部用の関数に付ける。

## コーディング方針

- `const` / `let` を使い、`var` は使わない。
- スプレッドシートの読み書きは `getValues()` / `setValues()` でまとめて行う。ループ内で `getValue()` / `setValue()` を呼ばない。
- `UrlFetchApp` で `muteHttpExceptions: true` を使う場合は、必ずステータスコードを確認する。
- 同時に実行されうる書き込み処理は `LockService` で排他制御する。
- 日付の整形は `Utilities.formatDate` でタイムゾーンを明示する。
- `appsscript.json` の `oauthScopes` は必要最小限にする。

## 秘密情報

- APIキー、トークン、パスワード、Webhook URLはコードに書かず、`PropertiesService.getScriptProperties()` から読む。必要なプロパティは名前だけをドキュメントに残す。
- 個人情報や、公開したくないスプレッドシートID・メールアドレスもコミットしない。
- claspの認証情報 `.clasprc.json` は絶対にコミットしない。

## 作業時の注意

- メール送信、ファイル削除、シートの上書き、トリガー作成など、実データに影響する関数は、ユーザーの確認なしに実行しない。
- claspを使う場合、`clasp push` はGAS側のコードを上書きする。ブラウザのエディタで直接編集された変更が消えないか、事前に確認する。
- `clasp push` と `clasp deploy` は、ユーザーに頼まれたときだけ実行する。
- ローカルではGASのサービスを実行できない。GAS上で動作確認していない変更は、未確認と伝える。
