/**
 * 売上データを月ごとに集計し、「月次サマリー」シートに表と棒グラフを出力する。
 *
 * 対象のスプレッドシートに紐づいたスクリプト(拡張機能 > Apps Script)として使う。
 * 初回は runDashboard を手動実行して結果を確認し、その後 setDailyTrigger を1回実行する。
 */

const SALES_SHEET_NAME = '売上データ';
const SUMMARY_SHEET_NAME = '月次サマリー';
const SUMMARY_HEADERS = ['月', '合計売上', '件数'];
const TRIGGER_TIME_ZONE = 'Asia/Tokyo';

/**
 * メイン処理。売上データを集計し、サマリー表とグラフを作り直す。
 */
function runDashboard() {
  // 手動実行とトリガー実行が重なり、書き込みが競合するのを防ぐ
  const lock = LockService.getScriptLock();
  lock.waitLock(30 * 1000);

  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const salesSheet = ss.getSheetByName(SALES_SHEET_NAME);
    if (!salesSheet) {
      throw new Error(`「${SALES_SHEET_NAME}」シートが見つかりません。`);
    }

    // 集計に失敗したとき既存のサマリーを消さないよう、クリアより先に集計する
    const summaryRows = aggregateByMonth_(salesSheet, ss.getSpreadsheetTimeZone());

    const summarySheet =
      ss.getSheetByName(SUMMARY_SHEET_NAME) || ss.insertSheet(SUMMARY_SHEET_NAME);
    writeSummary_(summarySheet, summaryRows);
    if (summaryRows.length > 0) {
      createMonthlyChart_(summarySheet, summaryRows.length);
    }

    // ロックを解放する前に、書き込みを確実に反映させる
    SpreadsheetApp.flush();
    console.log(`集計が完了しました(${summaryRows.length}か月分)。`);
  } finally {
    lock.releaseLock();
  }
}

/**
 * 毎朝9時に runDashboard を実行するトリガーを登録する。
 * 何度実行しても重複しないよう、既存の runDashboard のトリガーは削除する。
 */
function setDailyTrigger() {
  const handlerName = 'runDashboard';

  ScriptApp.getProjectTriggers()
    .filter((trigger) => trigger.getHandlerFunction() === handlerName)
    .forEach((trigger) => ScriptApp.deleteTrigger(trigger));

  // GASの仕様上、実行時刻は9:00ちょうどではなく前後15分ほどずれることがある
  ScriptApp.newTrigger(handlerName)
    .timeBased()
    .everyDays(1)
    .atHour(9)
    .nearMinute(0)
    .inTimezone(TRIGGER_TIME_ZONE)
    .create();

  console.log('毎朝9時の自動実行を登録しました。');
}

/**
 * 売上データの全行を読み込み、月ごとに集計する。
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet 「売上データ」シート
 * @param {string} timeZone スプレッドシートのタイムゾーン
 * @return {Array<Array<string|number>>} [月, 合計売上, 件数] の配列(古い月順)
 */
function aggregateByMonth_(sheet, timeZone) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) {
    return []; // 見出し行のみ、または空のシート
  }

  const rows = sheet.getRange(2, 1, lastRow - 1, 4).getValues();
  const totals = new Map();
  const skippedRows = [];

  rows.forEach((row, index) => {
    // 完全な空行は無視する
    if (row.every((value) => value === '')) {
      return;
    }

    const monthKey = toMonthKey_(row[0], timeZone);
    const amount = row[3];
    // 日付または金額が不正な行は、集計せずに行番号を記録する
    if (!monthKey || typeof amount !== 'number' || !Number.isFinite(amount)) {
      skippedRows.push(index + 2);
      return;
    }

    const current = totals.get(monthKey) || { total: 0, count: 0 };
    current.total += amount;
    current.count += 1;
    totals.set(monthKey, current);
  });

  if (skippedRows.length > 0) {
    console.warn(
      `日付または金額が不正なため、${skippedRows.length}行を集計から除外しました。` +
        `行番号: ${skippedRows.join(', ')}`
    );
  }

  // キーは「yyyy-MM」形式なので、文字列順に並べると古い月順になる
  return Array.from(totals.keys())
    .sort()
    .map((key) => {
      const [year, month] = key.split('-').map(Number);
      const { total, count } = totals.get(key);
      return [`${year}年${month}月`, total, count];
    });
}

/**
 * 日付を「yyyy-MM」形式の月キーに変換する。
 * @param {*} value 日付、または「2026/01/05」「2026-01-05」形式の文字列
 * @param {string} timeZone タイムゾーン
 * @return {?string} 月キー。日付として解釈できない場合は null
 */
function toMonthKey_(value, timeZone) {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime())
      ? null
      : Utilities.formatDate(value, timeZone, 'yyyy-MM');
  }

  // 日付が文字列として入力されている場合
  const match = String(value).trim().match(/^(\d{4})[\/-](\d{1,2})[\/-]\d{1,2}$/);
  if (!match || Number(match[2]) < 1 || Number(match[2]) > 12) {
    return null;
  }
  return `${match[1]}-${match[2].padStart(2, '0')}`;
}

/**
 * サマリーシートをクリアし、集計結果を書き込む。
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet 「月次サマリー」シート
 * @param {Array<Array<string|number>>} summaryRows 集計結果
 */
function writeSummary_(sheet, summaryRows) {
  // clear() ではグラフが消えないため、個別に削除する
  sheet.getCharts().forEach((chart) => sheet.removeChart(chart));
  sheet.clear();

  const values = [SUMMARY_HEADERS, ...summaryRows];
  // 「2026年1月」が日付に自動変換されないよう、A列は先に文字列形式にする
  sheet.getRange(1, 1, values.length, 1).setNumberFormat('@');
  sheet.getRange(1, 1, values.length, SUMMARY_HEADERS.length).setValues(values);
  sheet.getRange(1, 1, 1, SUMMARY_HEADERS.length).setFontWeight('bold');

  if (summaryRows.length > 0) {
    sheet.getRange(2, 2, summaryRows.length, 2).setNumberFormat('#,##0');
  }
}

/**
 * 合計売上の月次推移を示す縦棒グラフを、表の右側に作成する。
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet 「月次サマリー」シート
 * @param {number} monthCount 集計した月数
 */
function createMonthlyChart_(sheet, monthCount) {
  const chart = sheet
    .newChart()
    .asColumnChart()
    .addRange(sheet.getRange(1, 1, monthCount + 1, 2)) // 見出しを含むA列(月)とB列(合計売上)
    .setNumHeaders(1)
    .setTitle('月次売上推移')
    .setXAxisTitle('月')
    .setYAxisTitle('合計売上')
    .setPosition(2, 5, 0, 0) // E2セルを左上にして配置
    .build();

  sheet.insertChart(chart);
}
