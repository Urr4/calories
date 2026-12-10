import { useEffect, useMemo, useState } from 'react';
import {
  Box,
  Button,
  Card,
  CardContent,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import { statsApi } from '../api/client';
import { addDays, toDateString } from '../dates';
import type { DayStats } from '../types';
import OptimizeDietPopover from '../components/OptimizeDietPopover';
import { nutrientLine, sumNutrients } from '../nutrients';

const f = (v: number, d = 0) => v.toFixed(d).replace('.', ',');

export default function PeriodPage() {
  const today = toDateString(new Date());
  const [from, setFrom] = useState(addDays(today, -6));
  const [to, setTo] = useState(today);
  const [days, setDays] = useState<DayStats[]>([]);
  const [optAnchor, setOptAnchor] = useState<HTMLElement | null>(null);

  useEffect(() => {
    if (from && to && from <= to) statsApi.get(from, to).then(setDays);
  }, [from, to]);

  const total = useMemo(() => sumNutrients(days), [days]);
  const n = Math.max(days.length, 1);
  const average = {
    calories: total.calories / n,
    saltG: total.saltG / n,
    proteinG: total.proteinG / n,
    carbsG: total.carbsG / n,
    fatG: total.fatG / n,
  };

  return (
    <Box sx={{ p: 2 }}>
      <Box sx={{ display: 'flex', gap: 2, mb: 2 }}>
        <TextField
          label="Von"
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
          slotProps={{ inputLabel: { shrink: true } }}
          fullWidth
        />
        <TextField
          label="Bis"
          type="date"
          value={to}
          onChange={(e) => setTo(e.target.value)}
          slotProps={{ inputLabel: { shrink: true } }}
          fullWidth
        />
      </Box>

      <Card sx={{ mb: 2 }}>
        <CardContent>
          <Typography variant="subtitle2">Summe ({days.length} Tage)</Typography>
          <Typography variant="body2" color="text.secondary">{nutrientLine(total)}</Typography>
          <Typography variant="subtitle2" sx={{ mt: 1 }}>Ø pro Tag</Typography>
          <Typography variant="body2" color="text.secondary">{nutrientLine(average)}</Typography>
          <Button variant="outlined" size="small" sx={{ mt: 1.5 }} disabled={!days.length || from > to}
            onClick={(e) => setOptAnchor(e.currentTarget)}>
            Ernährung optimieren
          </Button>
        </CardContent>
      </Card>
      <OptimizeDietPopover anchorEl={optAnchor} kind="diet" from={from} to={to} onClose={() => setOptAnchor(null)} />

      <Box sx={{ overflowX: 'auto' }}>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Tag</TableCell>
              <TableCell align="right">kcal</TableCell>
              <TableCell align="right">Eiweiß</TableCell>
              <TableCell align="right">KH</TableCell>
              <TableCell align="right">Fett</TableCell>
              <TableCell align="right">Salz</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {days.map((d) => (
              <TableRow key={d.date}>
                <TableCell>{d.date.slice(5).split('-').reverse().join('.')}</TableCell>
                <TableCell align="right">{f(d.calories)}</TableCell>
                <TableCell align="right">{f(d.proteinG, 1)}</TableCell>
                <TableCell align="right">{f(d.carbsG, 1)}</TableCell>
                <TableCell align="right">{f(d.fatG, 1)}</TableCell>
                <TableCell align="right">{f(d.saltG, 2)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Box>
    </Box>
  );
}
