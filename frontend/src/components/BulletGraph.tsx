import { Box, Typography } from '@mui/material';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  ReferenceLine,
  Cell,
  ResponsiveContainer,
  Tooltip,
} from 'recharts';
import type { Nutrients, Targets } from '../types';

interface Row {
  label: string;
  value: number;
  target: number;
  unit: string;
  decimals: number;
  pct: number;
  color: string;
}

function buildRow(
  label: string,
  unit: string,
  decimals: number,
  value: number,
  target: number,
  color: string
): Row {
  return { label, unit, decimals, value, target, color, pct: target > 0 ? (value / target) * 100 : 0 };
}

const fmt = (v: number, decimals: number) => v.toFixed(decimals).replace('.', ',');

// Horizontal bars show each value as a percentage of its target; the dashed
// line marks 100 % (the target).
export default function BulletGraph({ values, targets }: { values: Nutrients; targets: Targets }) {
  const data: Row[] = [
    buildRow('Kalorien', 'kcal', 0, values.calories, targets.calories, '#2e7d32'),
    buildRow('Salz', 'g', 1, values.saltG, targets.saltG, '#455a64'),
    buildRow('Fett', 'g', 0, values.fatG, targets.fatG, '#f9a825'),
    buildRow('Eiweiß', 'g', 0, values.proteinG, targets.proteinG, '#6a1b9a'),
  ];
  const maxPct = Math.max(100, ...data.map((d) => d.pct)) * 1.1;

  return (
    <Box sx={{ px: 1, py: 1 }}>
      <ResponsiveContainer width="100%" height={160}>
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 24, left: 4, bottom: 4 }}>
          <XAxis type="number" domain={[0, maxPct]} hide />
          <YAxis
            type="category"
            dataKey="label"
            width={70}
            tick={{ fontSize: 12 }}
            axisLine={false}
            tickLine={false}
          />
          <ReferenceLine x={100} stroke="#333" strokeDasharray="3 3" />
          <Tooltip
            formatter={
              ((_v: unknown, _n: unknown, item: { payload?: Row }) => {
                const r = item?.payload;
                if (!r) return '';
                return [`${fmt(r.value, r.decimals)} / ${fmt(r.target, r.decimals)} ${r.unit}`, r.label];
              }) as never
            }
          />
          <Bar dataKey="pct" radius={[0, 6, 6, 0]} barSize={18}>
            {data.map((row) => (
              <Cell key={row.label} fill={row.pct > 100 ? '#ed6c02' : row.color} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', px: 1 }}>
        {data.map((r) => (
          <Typography key={r.label} variant="caption" color="text.secondary">
            {fmt(r.value, r.decimals)}/{fmt(r.target, r.decimals)} {r.unit}
          </Typography>
        ))}
      </Box>
    </Box>
  );
}
