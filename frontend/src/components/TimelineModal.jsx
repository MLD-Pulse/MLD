import { Modal, EmptyState } from './ui';
import { isAiCheck, getScore, formatDateTime, recordTime } from '../utils/score';
import { exportTimelineXlsx, exportTimelineCsv } from '../utils/exportTimeline';

export default function TimelineModal({ open, onClose, timeline = [], report, fallbackName }) {
  const has = timeline && timeline.length > 0;
  const focusedCount = has ? timeline.filter((c) => c.focused && !isAiCheck(c)).length : 0;
  const aiCount = has ? timeline.filter(isAiCheck).length : 0;
  const name = report?.name || fallbackName;

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      icon="bi-clock-history"
      flush
      title={<>Session timeline{name && <span className="chip chip-neutral">{name}</span>}</>}
      footer={(
        <>
          <button type="button" className="btn btn-light me-auto" onClick={onClose}>Close</button>
          <button type="button" className="btn btn-outline-primary" disabled={!has} onClick={() => exportTimelineCsv(timeline, report, fallbackName)}>
            <i className="bi bi-filetype-csv me-1" aria-hidden="true" />CSV
          </button>
          <button type="button" className="btn btn-primary" disabled={!has} onClick={() => exportTimelineXlsx(timeline, report, fallbackName)}>
            <i className="bi bi-file-earmark-excel me-1" aria-hidden="true" />Excel (.xlsx)
          </button>
        </>
      )}
    >
      {report && (
        <div className="d-flex flex-wrap gap-2 px-4 py-3" style={{ borderBottom: '1px solid var(--border-soft)', fontSize: 13 }}>
          <span className="chip chip-primary">Score {getScore(report)}%</span>
          {report.sessionCode && <span className="chip chip-neutral font-mono">{report.sessionCode}</span>}
          {recordTime(report) && <span className="chip chip-neutral">{formatDateTime(recordTime(report))}</span>}
          {has && <span className="chip chip-engaged">{focusedCount} focused checks</span>}
          {aiCount > 0 && <span className="chip chip-low"><i className="bi bi-robot" aria-hidden="true" />{aiCount} AI flags</span>}
        </div>
      )}
      {!has ? (
        <EmptyState icon="bi-clock" title="No timeline activity stored">Activity is recorded every 10 seconds while the desktop agent is connected.</EmptyState>
      ) : (
        <div className="table-scroll">
          <table className="mld-table">
            <thead>
              <tr><th scope="col" style={{ width: '14%' }}>Time</th><th scope="col">Active window</th><th scope="col" style={{ width: '22%' }}>Classification</th></tr>
            </thead>
            <tbody>
              {timeline.map((check, index) => {
                const ai = isAiCheck(check);
                return (
                  <tr key={index} className={ai ? 'row-alert' : ''}>
                    <td className="fw-semibold">{index * 10}s</td>
                    <td className={ai ? 'text-low fw-semibold' : 'text-muted'} style={{ wordBreak: 'break-word', whiteSpace: 'normal' }}>
                      {ai && <i className="bi bi-robot me-1" aria-hidden="true" />}{check.window || 'Desktop Workspace'}
                    </td>
                    <td>
                      {ai ? <span className="chip chip-low">AI detected</span>
                        : check.focused ? <span className="chip chip-engaged">Focused</span>
                          : <span className="chip chip-focused">Distracted</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}
