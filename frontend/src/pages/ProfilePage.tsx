import { useCallback, useEffect, useState } from 'react';
import {
  Alert, Box, Button, Card, CardContent, CircularProgress, Dialog, DialogActions, DialogContent,
  DialogTitle, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography,
} from '@mui/material';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import OptimizeDietPopover from '../components/OptimizeDietPopover';
import { errorMessage, profileApi, targetsApi, weightsApi } from '../api/client';
import type { NutrientNeeds, Profile, Targets, WeightEntry } from '../types';

const f = (v: number, d = 1) => v.toFixed(d).replace('.', ',');
const shortDate = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.`;

interface Props {
  profile: Profile | null;
  onWeightChanged: () => void;
  onTargetsChanged: (t: Targets) => void;
}

const NEED_ROWS: { key: keyof Targets['ideal']; label: string; unit: string; d: number }[] = [
  { key: 'calories', label: 'Kalorien', unit: 'kcal', d: 0 },
  { key: 'fatG', label: 'Fett', unit: 'g', d: 0 },
  { key: 'carbsG', label: 'Kohlenhydrate', unit: 'g', d: 0 },
  { key: 'proteinG', label: 'Eiweiß', unit: 'g', d: 0 },
  { key: 'saltG', label: 'Salz', unit: 'g', d: 1 },
];

function NeedsDialog({ needs, onClose, onAdopted }: { needs: NutrientNeeds; onClose: () => void; onAdopted: (t: Targets) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const adopt = async () => {
    setBusy(true);
    setError(null);
    try {
      onAdopted(await targetsApi.save(needs.proposed));
      onClose();
    } catch (err) {
      setError(errorMessage(err, 'Übernehmen fehlgeschlagen.'));
      setBusy(false);
    }
  };
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Nährstoffbedarf pro Tag</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          {f(needs.weightKg)} kg · {needs.ageYears} Jahre · {needs.heightCm} cm · Aktivität: {needs.activityLabel} ·
          Abnehmziel {f(needs.weeklyLossKg, 2)} kg/Woche
        </Typography>
        {needs.warnings.map((w) => <Alert key={w} severity="warning" sx={{ mb: 1 }}>{w}</Alert>)}
        {error && <Alert severity="error" sx={{ mb: 1 }}>{error}</Alert>}
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell />
              <TableCell align="right">Min</TableCell>
              <TableCell align="right">Optimum</TableCell>
              <TableCell align="right">Max</TableCell>
              <TableCell align="right">Aktuell Soll</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {NEED_ROWS.map(({ key, label, unit, d }) => (
              <TableRow key={key}>
                <TableCell>{label} ({unit})</TableCell>
                <TableCell align="right">{f(needs.proposed.min[key], d)}</TableCell>
                <TableCell align="right"><b>{f(needs.proposed.ideal[key], d)}</b></TableCell>
                <TableCell align="right">{f(needs.proposed.max[key], d)}</TableCell>
                <TableCell align="right" sx={{ color: 'text.secondary' }}>{f(needs.current.ideal[key], d)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1.5 }}>
          Grundumsatz {needs.bmr} kcal, Erhaltungsbedarf {needs.maintenanceCalories} kcal, Defizit {needs.dailyDeficit} kcal/Tag
          (Mifflin-St-Jeor, männlich; 7700 kcal je kg). Eiweiß richtet sich nach deinem eigenen Eiweißziel, Fett 20–35 %
          und Kohlenhydrate 40–60 % der Kalorien. Richtwerte, keine medizinische Beratung.
        </Typography>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>Schließen</Button>
        <Button variant="contained" onClick={adopt} disabled={busy}>Als Soll-Mengen übernehmen</Button>
      </DialogActions>
    </Dialog>
  );
}

// "Ich" tab: current weight, new measurement, weight chart and nutrient need.
export default function ProfilePage({ profile, onWeightChanged, onTargetsChanged }: Props) {
  const [entries, setEntries] = useState<WeightEntry[]>([]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [needs, setNeeds] = useState<NutrientNeeds | null>(null);
  const [latest, setLatest] = useState<WeightEntry[]>([]);
  const [whyAnchor, setWhyAnchor] = useState<HTMLElement | null>(null);

  const load = useCallback(async () => {
    try {
      setEntries(await weightsApi.list({ from: from || undefined, to: to || undefined }));
      setLatest(await weightsApi.list());
    } catch (err) {
      setError(errorMessage(err, 'Gewichte konnten nicht geladen werden.'));
    }
  }, [from, to]);

  useEffect(() => {
    if (!from || !to || from <= to) load();
  }, [load, from, to]);

  const last = latest[latest.length - 1];
  const prev = latest[latest.length - 2];
  const notLost = !!last && !!prev && last.weightKg >= prev.weightKg;

  const weight = Number(input.replace(',', '.'));

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await weightsApi.add(weight);
      setInput('');
      await load();
      onWeightChanged();
    } catch (err) {
      setError(errorMessage(err, 'Speichern fehlgeschlagen.'));
    } finally {
      setBusy(false);
    }
  };

  const checkNeeds = async () => {
    setBusy(true);
    setError(null);
    try {
      setNeeds(await profileApi.needs());
    } catch (err) {
      setError(errorMessage(err, 'Nährstoffbedarf konnte nicht berechnet werden.'));
    } finally {
      setBusy(false);
    }
  };

  const data = entries.map((e) => ({ ...e, label: shortDate(e.date) }));

  return (
    <Box sx={{ p: 2 }}>
      <Stack spacing={2}>
        {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
        <Card>
          <CardContent>
            <Typography variant="body2" color="text.secondary">Aktuelles Gewicht</Typography>
            <Typography variant="h3">{profile?.currentWeightKg != null ? `${f(profile.currentWeightKg)} kg` : '–'}</Typography>
            <Box sx={{ display: 'flex', gap: 1, mt: 2 }}>
              <TextField
                size="small"
                label="Neues Gewicht (kg)"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && weight >= 20 && !busy && save()}
                slotProps={{ htmlInput: { inputMode: 'decimal' } }}
                fullWidth
              />
              <Button variant="contained" onClick={save} disabled={busy || !(weight >= 20 && weight <= 500)}>
                Speichern
              </Button>
            </Box>
            {notLost && (
              <Button sx={{ mt: 1 }} variant="outlined" onClick={(e) => setWhyAnchor(e.currentTarget)}>
                Was war los?
              </Button>
            )}
          </CardContent>
        </Card>
        <OptimizeDietPopover anchorEl={whyAnchor} kind="weight" onClose={() => setWhyAnchor(null)} />

        <Card>
          <CardContent>
            <Box sx={{ display: 'flex', gap: 2, mb: 2 }}>
              <TextField label="Von" type="date" size="small" value={from} onChange={(e) => setFrom(e.target.value)}
                slotProps={{ inputLabel: { shrink: true } }} fullWidth />
              <TextField label="Bis" type="date" size="small" value={to} onChange={(e) => setTo(e.target.value)}
                slotProps={{ inputLabel: { shrink: true } }} fullWidth />
            </Box>
            <Typography variant="caption" color="text.secondary">
              {from || to ? 'Messungen im gewählten Zeitraum' : 'Letzte 10 Messungen'}
              {(from || to) && <Button size="small" onClick={() => { setFrom(''); setTo(''); }}>Zurücksetzen</Button>}
            </Typography>
            {data.length === 0 ? (
              <Typography color="text.secondary" sx={{ py: 3 }}>Keine Messungen.</Typography>
            ) : (
              <Box sx={{ height: 260, mt: 1 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={data} margin={{ top: 8, right: 16, bottom: 0, left: -12 }}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="label" />
                    <YAxis domain={['dataMin - 1', 'dataMax + 1']} tickFormatter={(v: number) => f(v, 0)} />
                    <Tooltip formatter={(v) => [`${f(Number(v))} kg`, 'Gewicht']} labelFormatter={(_, p) => p?.[0]?.payload?.date ?? ''} />
                    <Line type="monotone" dataKey="weightKg" stroke="#1976d2" strokeWidth={2} dot isAnimationActive={false} />
                  </LineChart>
                </ResponsiveContainer>
              </Box>
            )}
          </CardContent>
        </Card>

        <Button
          variant="outlined"
          size="large"
          onClick={checkNeeds}
          disabled={busy}
          startIcon={busy ? <CircularProgress size={18} /> : undefined}
        >
          Nährstoffbedarf prüfen
        </Button>
      </Stack>
      {needs && <NeedsDialog needs={needs} onClose={() => setNeeds(null)} onAdopted={onTargetsChanged} />}
    </Box>
  );
}
