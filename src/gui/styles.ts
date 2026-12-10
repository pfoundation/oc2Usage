/**
 * Styles for the `/usage` dialog. Colors derive from the dialog's text color so they follow the user's theme; the
 * warning and danger tones match the TUI's 70% / 90% thresholds.
 */
export const USAGE_STYLES = `
.oc-usage-table {
  width: 100%;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
}
.oc-usage-table th,
.oc-usage-table td {
  padding: 8px 8px 8px 0;
  text-align: left;
  vertical-align: top;
}
.oc-usage-table thead th {
  font-size: 0.85em;
  font-weight: 500;
  opacity: 0.6;
}
.oc-usage-table tbody tr {
  border-top: 1px solid color-mix(in srgb, currentColor 10%, transparent);
}
.oc-usage-table tbody tr.oc-usage-sub,
.oc-usage-table tbody tr.oc-usage-message {
  border-top: none;
}
.oc-usage-table tbody th {
  font-weight: 500;
  white-space: nowrap;
}
.oc-usage-table tr.oc-usage-sub th {
  padding-left: 16px;
  font-weight: 400;
  opacity: 0.75;
}
.oc-usage-product {
  font-weight: 400;
  opacity: 0.6;
}
.oc-usage-table tr.oc-usage-failed th {
  color: #dc2626;
}
.oc-usage-window {
  min-width: 96px;
}
.oc-usage-bar {
  height: 4px;
  overflow: hidden;
  border-radius: 2px;
  background: color-mix(in srgb, currentColor 12%, transparent);
}
.oc-usage-fill {
  height: 100%;
  border-radius: inherit;
  background: color-mix(in srgb, currentColor 55%, transparent);
}
.oc-usage-window[data-tone="warning"] .oc-usage-fill {
  background: #d97706;
}
.oc-usage-window[data-tone="warning"] .oc-usage-percent {
  color: #d97706;
}
.oc-usage-window[data-tone="danger"] .oc-usage-fill {
  background: #dc2626;
}
.oc-usage-window[data-tone="danger"] .oc-usage-percent {
  color: #dc2626;
}
.oc-usage-figures {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  margin-top: 4px;
  font-size: 0.85em;
}
.oc-usage-muted,
.oc-usage-note {
  opacity: 0.6;
}
.oc-usage-note {
  font-size: 0.85em;
}
.oc-usage-failed .oc-usage-note,
.oc-usage-failed + .oc-usage-message .oc-usage-note {
  color: #dc2626;
  opacity: 1;
}
`;
