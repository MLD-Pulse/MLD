import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';
import { getScore, isAiCheck, recordTime } from './score';

function classify(check) {
  if (isAiCheck(check)) return 'AI Assistance Detected';
  return check.focused ? 'Focused' : 'Distracted';
}

function safeName(name) {
  return (name || 'Participant').replace(/[^a-zA-Z0-9_-]/g, '_');
}

export async function exportTimelineXlsx(timeline, report, fallbackName) {
  const participantName = report?.name || fallbackName || 'Participant';
  const scorePct = getScore(report);
  const t = recordTime(report);
  const sessionTime = t ? new Date(t).toLocaleString() : new Date().toLocaleString();

  const workbook = new ExcelJS.Workbook();
  const ws = workbook.addWorksheet('Timeline Activity');
  ws.mergeCells('A1:C1');
  ws.getCell('A1').value = 'Meeting Leech Detector — Session Timeline Activity';
  ws.getCell('A1').font = { size: 14, bold: true, color: { argb: 'FF1E293B' } };
  ws.getCell('A2').value = `Participant: ${participantName}`;
  ws.getCell('B2').value = `Avg Score: ${scorePct}%`;
  ws.getCell('C2').value = `Date & Time: ${sessionTime}`;
  ['A2', 'B2', 'C2'].forEach((ref) => { ws.getCell(ref).font = { italic: true, color: { argb: 'FF475569' } }; });
  ws.addRow([]);
  const header = ws.addRow(['Time (s)', 'Active Window / Application', 'Classification']);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4F46E5' } };
    cell.alignment = { vertical: 'middle' };
  });
  ws.columns = [{ width: 14 }, { width: 55 }, { width: 24 }];

  timeline.forEach((check, index) => {
    const ai = isAiCheck(check);
    const row = ws.addRow([`${index * 10}s`, check.window || 'Desktop Workspace', classify(check)]);
    const bg = ai ? 'FFFFE4E6' : (check.focused ? 'FFDCFCE7' : 'FFFEE2E2');
    const fg = ai ? 'FF991B1B' : (check.focused ? 'FF166534' : 'FF991B1B');
    row.getCell(3).font = { bold: true, color: { argb: fg } };
    row.getCell(3).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  saveAs(blob, `${safeName(participantName)}_Timeline_Activity.xlsx`);
}

export function exportTimelineCsv(timeline, report, fallbackName) {
  const participantName = report?.name || fallbackName || 'Participant';
  const rows = [['Time (s)', 'Active Window', 'Classification']];
  timeline.forEach((check, index) => {
    const win = (check.window || 'Desktop Workspace').replace(/"/g, '""');
    rows.push([`${index * 10}s`, `"${win}"`, classify(check)]);
  });
  const blob = new Blob([rows.map((r) => r.join(',')).join('\n')], { type: 'text/csv;charset=utf-8;' });
  saveAs(blob, `${safeName(participantName)}_Timeline_Activity.csv`);
}
