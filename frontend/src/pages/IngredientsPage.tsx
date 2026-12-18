import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  List,
  ListItemButton,
  ListItemText,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { errorMessage, ingredientsApi } from '../api/client';
import type { BarcodeProduct, Ingredient, IngredientAccuracy, IngredientKind, NutrientsPer100g } from '../types';
import BarcodeScanDialog from '../components/BarcodeScanDialog';
import BarcodeConfirmDialog from '../components/BarcodeConfirmDialog';
import IngredientPickerDialog from '../components/IngredientPickerDialog';

const FIELDS = [
  ['caloriesPer100g', 'kcal'],
  ['fatPer100g', 'Fett (g)'],
  ['carbsPer100g', 'Kohlenhydrate (g)'],
  ['proteinPer100g', 'Eiweiß (g)'],
  ['saltPer100g', 'Salz (g)'],
] as const;

type Field = (typeof FIELDS)[number][0];

const SOURCE_LABEL: Record<Ingredient['source'], string> = {
  openfoodfacts: 'Open Food Facts',
  usda: 'USDA',
  web: 'Online',
  manual: 'manuell',
};

const KIND_LABEL: Record<IngredientKind, string> = { ingredient: 'Zutat', dish: 'Gericht' };
const ACCURACY_LABEL: Record<IngredientAccuracy, string> = { precise: 'Präzise', estimated: 'Geschätzt' };

function Tags({ i }: { i: Ingredient }) {
  return (
    <Stack direction="row" spacing={0.5} component="span" sx={{ display: 'inline-flex', mr: 1, verticalAlign: 'middle' }}>
      <Chip size="small" label={KIND_LABEL[i.kind]} color={i.kind === 'dish' ? 'secondary' : 'default'} />
      <Chip size="small" variant="outlined" label={ACCURACY_LABEL[i.accuracy]} color={i.accuracy === 'estimated' ? 'warning' : 'success'} />
    </Stack>
  );
}

function EditDialog({ ingredient, onClose, onChanged }: {
  ingredient: Ingredient;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [name, setName] = useState(ingredient.name);
  const [kind, setKind] = useState<IngredientKind>(ingredient.kind);
  const [accuracy, setAccuracy] = useState<IngredientAccuracy>(ingredient.accuracy);
  const [nutritionState, setNutritionState] = useState<'raw' | 'cooked'>(ingredient.nutritionState);
  const [values, setValues] = useState<Record<Field, string>>(
    Object.fromEntries(FIELDS.map(([k]) => [k, String(ingredient[k])])) as Record<Field, string>
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [fiber, setFiber] = useState(ingredient.fiberPer100g != null ? String(ingredient.fiberPer100g) : '');
  const fiberNum = fiber.trim() === '' ? null : Number(fiber.replace(',', '.'));
  const fiberOk = fiberNum === null || (Number.isFinite(fiberNum) && fiberNum >= 0);
  const nums = Object.fromEntries(
    FIELDS.map(([k]) => [k, Number(values[k].replace(',', '.'))])
  ) as Record<Field, number>;
  const valid = fiberOk && name.trim() !== '' && FIELDS.every(([k]) => values[k].trim() !== '' && nums[k] >= 0);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onChanged();
    } catch (err) {
      setError(errorMessage(err, 'Aktion fehlgeschlagen.'));
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>Zutat bearbeiten</DialogTitle>
      <DialogContent>
        <Stack spacing={1.5} sx={{ pt: 1 }}>
          {error && <Alert severity="error">{error}</Alert>}
          <Typography variant="caption" color="text.secondary">
            Quelle: {SOURCE_LABEL[ingredient.source]}. Bereits gespeicherte Mahlzeiten behalten ihre
            Werte, Änderungen gelten für neue Einträge.
          </Typography>
          <TextField size="small" label="Name" value={name} onChange={(e) => setName(e.target.value)} />
          <Stack direction="row" spacing={1}>
            <TextField select size="small" label="Art" value={kind} onChange={(e) => setKind(e.target.value as IngredientKind)} fullWidth>
              {Object.entries(KIND_LABEL).map(([k, l]) => <MenuItem key={k} value={k}>{l}</MenuItem>)}
            </TextField>
            <TextField select size="small" label="Genauigkeit" value={accuracy} onChange={(e) => setAccuracy(e.target.value as IngredientAccuracy)} fullWidth>
              {Object.entries(ACCURACY_LABEL).map(([k, l]) => <MenuItem key={k} value={k}>{l}</MenuItem>)}
            </TextField>
          </Stack>
          <TextField select size="small" label="Werte beziehen sich auf" value={nutritionState} onChange={(e) => setNutritionState(e.target.value as 'raw' | 'cooked')} helperText="Für Umrechnung gekocht/ungekocht (z. B. Nudeln)" fullWidth>
            <MenuItem value="raw">ungekocht / roh (wie auf der Packung)</MenuItem>
            <MenuItem value="cooked">gekocht / zubereitet</MenuItem>
          </TextField>
          <Typography variant="body2" color="text.secondary">Werte je 100 g:</Typography>
          {FIELDS.map(([k, label]) => (
            <TextField
              key={k}
              size="small"
              label={label}
              value={values[k]}
              onChange={(e) => setValues({ ...values, [k]: e.target.value })}
              slotProps={{ htmlInput: { inputMode: 'decimal' } }}
            />
          ))}
          <TextField
            size="small"
            label="Ballaststoffe (g, optional)"
            value={fiber}
            onChange={(e) => setFiber(e.target.value)}
            error={!fiberOk}
            slotProps={{ htmlInput: { inputMode: 'decimal' } }}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button
          color="error"
          disabled={busy}
          onClick={() => window.confirm(`„${ingredient.name}“ löschen?`) && run(() => ingredientsApi.remove(ingredient.id))}
          sx={{ mr: 'auto' }}
        >
          Löschen
        </Button>
        <Button onClick={onClose}>Abbrechen</Button>
        <Button
          variant="contained"
          disabled={busy || !valid}
          onClick={() => run(() => ingredientsApi.update(ingredient.id, { name: name.trim(), ...nums, fiberPer100g: fiberNum, kind, accuracy, nutritionState }))}
        >
          Speichern
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// Captures an already stored ingredient again: same flow as for a new one
// (search, barcode scan, online estimate or manual values); the result
// replaces the stored values under the same name.
function RecaptureFlow({ ingredient, onDone, onClose }: {
  ingredient: Ingredient;
  onDone: () => void;
  onClose: () => void;
}) {
  const [scanning, setScanning] = useState(false);
  const [product, setProduct] = useState<BarcodeProduct | null>(null);
  const [busy, setBusy] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);

  const detected = async (barcode: string) => {
    if (busy) return;
    setBusy(true);
    setScanError(null);
    try {
      setProduct(await ingredientsApi.lookup(barcode));
    } catch (err) {
      setScanError(errorMessage(err, 'Barcode konnte nicht aufgelöst werden.'));
    } finally {
      setBusy(false);
    }
  };

  const confirm = async (values: NutrientsPer100g) => {
    if (!product || busy) return;
    setBusy(true);
    setScanError(null);
    try {
      await ingredientsApi.save(ingredient.name, {
        ...values, source: 'openfoodfacts', sourceId: product.barcode, barcode: product.barcode,
        productName: product.name, kind: ingredient.kind,
      });
      onDone();
    } catch (err) {
      setScanError(errorMessage(err, 'Speichern fehlgeschlagen.'));
      setBusy(false);
    }
  };

  if (!scanning) {
    return (
      <IngredientPickerDialog
        ingredientName={ingredient.name}
        kind={ingredient.kind}
        onResolved={onDone}
        onScan={() => setScanning(true)}
        onClose={onClose}
      />
    );
  }
  return product ? (
    <BarcodeConfirmDialog
      product={product}
      ingredientName={ingredient.name}
      busy={busy}
      error={scanError}
      onConfirm={confirm}
      onRescan={() => { setProduct(null); setScanError(null); }}
    />
  ) : (
    <BarcodeScanDialog
      open
      ingredientName={ingredient.name}
      busy={busy}
      error={scanError}
      onDetected={detected}
      onClose={() => setScanning(false)}
    />
  );
}

// Lists the stored ingredients (searchable) so wrong values can be corrected.
export default function IngredientsPage() {
  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<'' | IngredientKind>('');
  const [accuracyFilter, setAccuracyFilter] = useState<'' | IngredientAccuracy>('');
  const [items, setItems] = useState<Ingredient[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Ingredient | null>(null);
  const [recapturing, setRecapturing] = useState<Ingredient | null>(null);

  const load = useCallback(async () => {
    try {
      setItems(await ingredientsApi.list(query, kindFilter || undefined, accuracyFilter || undefined));
      setError(null);
    } catch (err) {
      setError(errorMessage(err, 'Zutaten konnten nicht geladen werden.'));
    }
  }, [query, kindFilter, accuracyFilter]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <Box sx={{ p: 2 }}>
      <Stack spacing={1.5}>
        {error && <Alert severity="error">{error}</Alert>}
        <TextField size="small" label="Zutat suchen" value={query} onChange={(e) => setQuery(e.target.value)} />
        <Stack direction="row" spacing={1}>
          <TextField select size="small" label="Art" value={kindFilter} onChange={(e) => setKindFilter(e.target.value as '' | IngredientKind)} fullWidth>
            <MenuItem value="">Alle</MenuItem>
            {Object.entries(KIND_LABEL).map(([k, l]) => <MenuItem key={k} value={k}>{l}</MenuItem>)}
          </TextField>
          <TextField select size="small" label="Genauigkeit" value={accuracyFilter} onChange={(e) => setAccuracyFilter(e.target.value as '' | IngredientAccuracy)} fullWidth>
            <MenuItem value="">Alle</MenuItem>
            {Object.entries(ACCURACY_LABEL).map(([k, l]) => <MenuItem key={k} value={k}>{l}</MenuItem>)}
          </TextField>
        </Stack>
        {items.length === 0 && <Typography color="text.secondary">Keine Zutaten gefunden.</Typography>}
        <List dense disablePadding>
          {items.map((i) => (
            <Box key={i.id} sx={{ borderBottom: 1, borderColor: 'divider', pb: 0.5 }}>
              <ListItemButton onClick={() => setEditing(i)}>
                <ListItemText
                  primary={<><Tags i={i} />{i.name}</>}
                  secondary={`${i.caloriesPer100g} kcal · ${i.fatPer100g} g Fett · ${i.carbsPer100g} g KH · ${i.proteinPer100g} g Eiweiß · ${i.saltPer100g} g Salz je 100 g · ${SOURCE_LABEL[i.source]}`}
                />
              </ListItemButton>
              <Button size="small" onClick={() => setRecapturing(i)} sx={{ ml: 1 }}>
                Neu erfassen
              </Button>
            </Box>
          ))}
        </List>
      </Stack>
      {recapturing && (
        <RecaptureFlow
          key={recapturing.id}
          ingredient={recapturing}
          onClose={() => setRecapturing(null)}
          onDone={() => {
            setRecapturing(null);
            load();
          }}
        />
      )}
      {editing && (
        <EditDialog
          key={editing.id}
          ingredient={editing}
          onClose={() => setEditing(null)}
          onChanged={() => {
            setEditing(null);
            load();
          }}
        />
      )}
    </Box>
  );
}
