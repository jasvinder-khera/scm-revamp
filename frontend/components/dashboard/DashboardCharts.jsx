import { useEffect, useRef } from "react";
import * as echarts from "echarts";

export default function DashboardCharts({ data, stats }) {
  const barRef = useRef(null);
  const lineRef = useRef(null);
  const segmentRef = useRef(null);
  const functionRef = useRef(null);
  const statusRef = useRef(null);
  const barChartRef = useRef(null);
  const lineChartRef = useRef(null);
  const segmentChartRef = useRef(null);
  const functionChartRef = useRef(null);
  const statusChartRef = useRef(null);

  useEffect(() => {
    if (
      !barRef.current ||
      !lineRef.current ||
      !segmentRef.current ||
      !functionRef.current ||
      !statusRef.current
    ) {
      return undefined;
    }

    const barChart = echarts.init(barRef.current);
    const lineChart = echarts.init(lineRef.current);
    const segmentChart = echarts.init(segmentRef.current);
    const functionChart = echarts.init(functionRef.current);
    const statusChart = echarts.init(statusRef.current);
    barChartRef.current = barChart;
    lineChartRef.current = lineChart;
    segmentChartRef.current = segmentChart;
    functionChartRef.current = functionChart;
    statusChartRef.current = statusChart;

    const resizeObserver = new ResizeObserver(() => {
      barChart.resize();
      lineChart.resize();
      segmentChart.resize();
      functionChart.resize();
      statusChart.resize();
    });
    resizeObserver.observe(barRef.current);
    resizeObserver.observe(lineRef.current);
    resizeObserver.observe(segmentRef.current);
    resizeObserver.observe(functionRef.current);
    resizeObserver.observe(statusRef.current);

    return () => {
      resizeObserver.disconnect();
      barChart.dispose();
      lineChart.dispose();
      segmentChart.dispose();
      functionChart.dispose();
      statusChart.dispose();
      barChartRef.current = null;
      lineChartRef.current = null;
      segmentChartRef.current = null;
      functionChartRef.current = null;
      statusChartRef.current = null;
    };
  }, []);

  useEffect(() => {
    const barChart = barChartRef.current;
    const lineChart = lineChartRef.current;
    const segmentChart = segmentChartRef.current;
    const functionChart = functionChartRef.current;
    const statusChart = statusChartRef.current;
    if (!barChart || !lineChart || !segmentChart || !functionChart || !statusChart) return;

    const buyerLabels = Array.isArray(data?.bar?.months) ? data.bar.months : [];
    const buyerCounts = Array.isArray(data?.bar?.counts) ? data.bar.counts : [];
    const trendDates = Array.isArray(data?.line?.dates) ? data.line.dates : [];
    const trendCounts = Array.isArray(data?.line?.prRequests)
      ? data.line.prRequests
      : [];
    const segmentLabels = Array.isArray(data?.segment?.labels)
      ? data.segment.labels
      : [];
    const segmentCounts = Array.isArray(data?.segment?.counts)
      ? data.segment.counts
      : [];
    const functionLabels = Array.isArray(data?.functionGraph?.labels)
      ? data.functionGraph.labels
      : [];
    const functionCounts = Array.isArray(data?.functionGraph?.counts)
      ? data.functionGraph.counts
      : [];

    barChart.setOption({
      color: ["#1473e6"],
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" } },
      grid: { top: 24, right: 20, bottom: 60, left: 48, containLabel: true },
      xAxis: {
        type: "category",
        data: buyerLabels,
        axisLabel: { interval: 0, rotate: buyerLabels.length > 5 ? 30 : 0 },
      },
      yAxis: { type: "value", minInterval: 1 },
      series: [
        {
          name: "Purchase Requests",
          type: "bar",
          data: buyerCounts,
          barMaxWidth: 48,
          itemStyle: { borderRadius: [3, 3, 0, 0] },
        },
      ],
      graphic: buyerLabels.length
        ? []
        : [
            {
              type: "text",
              left: "center",
              top: "middle",
              style: { text: "No buyer data for this period", fill: "#6b7280" },
            },
          ],
    }, true);

    lineChart.setOption({
      color: ["#1473e6"],
      tooltip: { trigger: "axis" },
      grid: { top: 24, right: 20, bottom: 40, left: 48, containLabel: true },
      xAxis: {
        type: "category",
        boundaryGap: false,
        data: trendDates,
      },
      yAxis: { type: "value", minInterval: 1 },
      series: [
        {
          name: "Purchase Requests",
          type: "line",
          data: trendCounts,
          smooth: true,
          showSymbol: trendDates.length <= 31,
          lineStyle: { width: 3 },
          areaStyle: { opacity: 0.12 },
        },
      ],
      graphic: trendDates.length
        ? []
        : [
            {
              type: "text",
              left: "center",
              top: "middle",
              style: { text: "No daily trend data for this period", fill: "#6b7280" },
            },
          ],
    }, true);

    const setPieOption = (chart, labels, counts, emptyMessage) => {
      chart.setOption({
        tooltip: { trigger: "item" },
        legend: { bottom: 0, type: "scroll" },
        series: [
          {
            type: "pie",
            radius: ["0%", "65%"],
            center: ["50%", "45%"],
            data: labels.map((name, index) => ({
              name,
              value: counts[index] ?? 0,
            })),
            label: { formatter: "{b}: {c}" },
          },
        ],
        graphic: labels.length
          ? []
          : [
              {
                type: "text",
                left: "center",
                top: "middle",
                style: { text: emptyMessage, fill: "#6b7280" },
              },
            ],
      }, true);
    };

    setPieOption(
      segmentChart,
      segmentLabels,
      segmentCounts,
      "No segment data for this period"
    );
    setPieOption(
      functionChart,
      functionLabels,
      functionCounts,
      "No function data for this period"
    );

    const statusData = [
      { name: "Open", value: stats?.openPr ?? 0 },
      { name: "Pending Approval", value: stats?.pendingPr ?? 0 },
      { name: "PO Released", value: stats?.totalPoReleased ?? 0 },
      { name: "Rejected", value: stats?.rejected ?? 0 },
      { name: "Closed", value: stats?.closedPr ?? 0 },
    ].filter(({ value }) => value > 0);

    statusChart.setOption({
      color: ["#4f46e5", "#eab308", "#16a34a", "#ef4444", "#6b7280"],
      tooltip: { trigger: "item" },
      legend: { bottom: 0, type: "scroll" },
      series: [
        {
          type: "pie",
          radius: ["35%", "65%"],
          center: ["50%", "45%"],
          data: statusData,
          label: { formatter: "{b}: {c}" },
        },
      ],
      graphic: statusData.length
        ? []
        : [
            {
              type: "text",
              left: "center",
              top: "middle",
              style: { text: "No PR status data for this period", fill: "#6b7280" },
            },
          ],
    }, true);
  }, [data, stats]);

  return (
    <div className="space-y-4">
      <div className="border border-gray-200 bg-white">
        <div className="flex items-center justify-between border-b border-gray-200 bg-[#f8f8f8] px-4 py-2">
          <h3 className="text-sm font-bold text-gray-800">Buyerwise PR Analysis</h3>
          <span className="text-xs text-gray-500"></span>
        </div>
        <div className="p-4">
          <div ref={barRef} role="img" aria-label="Buyerwise purchase request analysis chart" style={{ width: "100%", height: 300 }} />
        </div>
      </div>

      <div className="border border-gray-200 bg-white">
        <div className="border-b border-gray-200 bg-[#f8f8f8] px-4 py-2">
          <h3 className="text-sm font-bold text-gray-800">Daily PR Trend</h3>
        </div>
        <div className="p-4">
          <div ref={lineRef} role="img" aria-label="Daily purchase request trend chart" style={{ width: "100%", height: 300 }} />
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        <div className="border border-gray-200 bg-white">
          <div className="border-b border-gray-200 bg-[#f8f8f8] px-4 py-2">
            <h3 className="text-sm font-bold text-gray-800">Segment-wise PR</h3>
          </div>
          <div className="p-4">
            <div ref={segmentRef} role="img" aria-label="Segment-wise purchase request analysis chart" style={{ width: "100%", height: 300 }} />
          </div>
        </div>

        <div className="border border-gray-200 bg-white">
          <div className="border-b border-gray-200 bg-[#f8f8f8] px-4 py-2">
            <h3 className="text-sm font-bold text-gray-800">Function-wise PR</h3>
          </div>
          <div className="p-4">
            <div ref={functionRef} role="img" aria-label="Function-wise purchase request analysis chart" style={{ width: "100%", height: 300 }} />
          </div>
        </div>
         <div className="border border-gray-200 bg-white">
          <div className="border-b border-gray-200 bg-[#f8f8f8] px-4 py-2">
            <h3 className="text-sm font-bold text-gray-800">PR Status</h3>
          </div>
          <div className="p-4">
            <div ref={statusRef} role="img" aria-label="Purchase request status breakdown pie chart" style={{ width: "100%", height: 300 }} />
          </div>
        </div>
      </div>
    </div>
  );
}
