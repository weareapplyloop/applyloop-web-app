import { useMemo, useState } from 'react';
import {
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Filler,
  Legend,
  LinearScale,
  LineElement,
  PointElement,
  Tooltip,
} from 'chart.js';
import { Bar, Line } from 'react-chartjs-2';
import { FiActivity, FiBarChart2 } from 'react-icons/fi';

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  Filler,
  Tooltip,
  Legend
);

export function PromptPerformanceChart({
  trend = [],
  summary = {},
  loading = false,
  title = 'Prompt Performance',
  subtitle = 'Cumulative acceptance rate across live prompt test runs',
}) {
  const safeTrend = useMemo(() => (Array.isArray(trend) ? trend : []), [trend]);

  const data = useMemo(() => {
    const labels = safeTrend.map((point) => point.label);
    const values = safeTrend.map((point) => point.acceptanceRate);
    const pointColors = safeTrend.map((point) =>
      point.status === 'accepted'
        ? '#10b981'
        : point.status === 'rejected'
          ? '#ef4444'
          : '#f59e0b'
    );

    return {
      labels,
      datasets: [
        {
          label: 'Acceptance Rate (%)',
          data: values,
          borderColor: '#10b981',
          backgroundColor: (ctx) => {
            const chart = ctx.chart;
            const { ctx: canvasCtx, chartArea } = chart;
            if (!chartArea) return 'rgba(16, 185, 129, 0.14)';
            const gradient = canvasCtx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
            gradient.addColorStop(0, 'rgba(16, 185, 129, 0.24)');
            gradient.addColorStop(1, 'rgba(16, 185, 129, 0.01)');
            return gradient;
          },
          fill: true,
          tension: 0.36,
          borderWidth: 2.5,
          pointRadius: 5,
          pointHoverRadius: 7,
          pointBackgroundColor: pointColors,
          pointBorderColor: '#ffffff',
          pointBorderWidth: 2,
        },
      ],
    };
  }, [safeTrend]);

  const options = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      interaction: {
        mode: 'index',
        intersect: false,
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#0f172a',
          titleColor: '#f8fafc',
          bodyColor: '#e2e8f0',
          padding: 12,
          cornerRadius: 10,
          displayColors: false,
          callbacks: {
            title: (items) => {
              const idx = items[0]?.dataIndex ?? 0;
              const point = safeTrend[idx];
              return point ? `${point.label} · ${point.date}` : '';
            },
            label: (item) => {
              const point = safeTrend[item.dataIndex];
              if (!point) return `${item.formattedValue}%`;
              return [
                `Cumulative Acceptance: ${point.acceptanceRate}%`,
                `Run Outcome: ${point.status.toUpperCase()}`,
                `Model: ${point.model}`,
              ];
            },
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          border: { display: false },
          ticks: {
            color: '#64748b',
            font: { size: 11, weight: '600' },
            maxRotation: 0,
            autoSkip: true,
          },
        },
        y: {
          min: 0,
          max: 100,
          border: { display: false },
          grid: {
            color: '#f1f5f9',
            drawTicks: false,
          },
          ticks: {
            stepSize: 25,
            color: '#94a3b8',
            font: { size: 11 },
            padding: 8,
            callback: (val) => `${val}%`,
          },
        },
      },
    }),
    [safeTrend]
  );

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs flex flex-col">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-950">{title}</h2>
          <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-emerald-700">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            {summary.acceptedRuns ?? 0} Accepted
          </span>
          <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-rose-700">
            <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
            {summary.rejectedRuns ?? 0} Rejected
          </span>
          {(summary.pendingRuns ?? 0) > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-amber-800">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
              {summary.pendingRuns} Pending
            </span>
          )}
        </div>
      </div>

      <div className="relative h-[250px] w-full">
        {loading ? (
          <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/50 text-xs text-slate-400">
            Loading live prompt trend…
          </div>
        ) : safeTrend.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/50 text-center px-4">
            <FiActivity className="h-6 w-6 text-slate-300" />
            <p className="mt-2 text-xs font-semibold text-slate-600">No prompt test runs recorded yet</p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Run a test in the Testing tab to plot live acceptance performance.
            </p>
          </div>
        ) : (
          <Line data={data} options={options} />
        )}
      </div>
    </section>
  );
}

export function PromptUsageChart({
  workflowUsage = [],
  modelUsage = [],
  versionUsage = [],
  loading = false,
  title = 'Prompt & AI Usage',
  subtitle = 'Live volume across workflows, models, and prompt versions',
}) {
  const defaultMode =
    workflowUsage.length > 0 ? 'workflow' : modelUsage.length > 0 ? 'model' : 'version';
  const [mode, setMode] = useState(defaultMode);

  const activeMode =
    mode === 'workflow' && workflowUsage.length === 0 && modelUsage.length > 0
      ? 'model'
      : mode;

  const chartData = useMemo(() => {
    if (activeMode === 'workflow') {
      return {
        labels: workflowUsage.map((w) => w.label),
        datasets: [
          {
            label: 'AI Calls (30d)',
            data: workflowUsage.map((w) => w.calls),
            backgroundColor: [
              'rgba(30, 80, 195, 0.88)',
              'rgba(124, 58, 237, 0.85)',
              'rgba(14, 165, 233, 0.85)',
              'rgba(16, 185, 129, 0.85)',
              'rgba(245, 158, 11, 0.85)',
              'rgba(236, 72, 153, 0.85)',
            ],
            borderRadius: 8,
            borderSkipped: false,
            maxBarThickness: 44,
          },
        ],
      };
    }

    if (activeMode === 'version') {
      return {
        labels: versionUsage.map((v) => v.label),
        datasets: [
          {
            label: 'Accepted',
            data: versionUsage.map((v) => v.accepted),
            backgroundColor: '#10b981',
            borderRadius: 6,
            maxBarThickness: 38,
          },
          {
            label: 'Rejected',
            data: versionUsage.map((v) => v.rejected),
            backgroundColor: '#ef4444',
            borderRadius: 6,
            maxBarThickness: 38,
          },
          {
            label: 'Pending',
            data: versionUsage.map((v) => v.pending),
            backgroundColor: '#f59e0b',
            borderRadius: 6,
            maxBarThickness: 38,
          },
        ],
      };
    }

    return {
      labels: modelUsage.map((m) =>
        m.model.length > 22 ? `${m.model.slice(0, 20)}…` : m.model
      ),
      datasets: [
        {
          label: 'Accepted',
          data: modelUsage.map((m) => m.accepted),
          backgroundColor: '#10b981',
          borderRadius: 6,
          maxBarThickness: 40,
        },
        {
          label: 'Rejected',
          data: modelUsage.map((m) => m.rejected),
          backgroundColor: '#ef4444',
          borderRadius: 6,
          maxBarThickness: 40,
        },
        {
          label: 'Pending',
          data: modelUsage.map((m) => m.pending),
          backgroundColor: '#f59e0b',
          borderRadius: 6,
          maxBarThickness: 40,
        },
      ],
    };
  }, [activeMode, workflowUsage, modelUsage, versionUsage]);

  const isStacked = activeMode !== 'workflow';

  const options = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          display: isStacked,
          position: 'bottom',
          labels: {
            boxWidth: 10,
            boxHeight: 10,
            usePointStyle: true,
            pointStyle: 'circle',
            color: '#64748b',
            font: { size: 11, weight: '600' },
            padding: 14,
          },
        },
        tooltip: {
          backgroundColor: '#0f172a',
          titleColor: '#f8fafc',
          bodyColor: '#e2e8f0',
          padding: 12,
          cornerRadius: 10,
          callbacks: {
            afterLabel: (ctx) => {
              if (activeMode === 'workflow') {
                const row = workflowUsage[ctx.dataIndex];
                if (row?.tokens) {
                  return `Tokens used: ${Number(row.tokens).toLocaleString()}`;
                }
              }
              return '';
            },
          },
        },
      },
      scales: {
        x: {
          stacked: isStacked,
          grid: { display: false },
          border: { display: false },
          ticks: {
            color: '#64748b',
            font: { size: 11, weight: '600' },
          },
        },
        y: {
          stacked: isStacked,
          beginAtZero: true,
          border: { display: false },
          grid: {
            color: '#f1f5f9',
            drawTicks: false,
          },
          ticks: {
            precision: 0,
            color: '#94a3b8',
            font: { size: 11 },
            padding: 8,
          },
        },
      },
    }),
    [isStacked, activeMode, workflowUsage]
  );

  const hasData =
    activeMode === 'workflow'
      ? workflowUsage.length > 0
      : activeMode === 'version'
        ? versionUsage.length > 0
        : modelUsage.length > 0;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs flex flex-col">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-950">{title}</h2>
          <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>
        </div>

        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5">
          {[
            { id: 'workflow', label: 'Workflows' },
            { id: 'model', label: 'By Model' },
            { id: 'version', label: 'By Version' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMode(tab.id)}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                activeMode === tab.id
                  ? 'bg-[#1E50C3] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="relative h-[250px] w-full">
        {loading ? (
          <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/50 text-xs text-slate-400">
            Loading live usage volume…
          </div>
        ) : !hasData ? (
          <div className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/50 text-center px-4">
            <FiBarChart2 className="h-6 w-6 text-slate-300" />
            <p className="mt-2 text-xs font-semibold text-slate-600">No usage recorded in this view yet</p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Switch tabs or run a prompt test / workshop call to populate this chart.
            </p>
          </div>
        ) : (
          <Bar data={chartData} options={options} />
        )}
      </div>
    </section>
  );
}
