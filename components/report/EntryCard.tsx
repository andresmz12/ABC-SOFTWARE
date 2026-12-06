import { View, Text, Image, TouchableOpacity, Switch } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { C, cardShadow } from '@/constants/theme';
import { ENTRY_KINDS } from '@/lib/reportService';
import type { ReportEntry } from '@/types';

const F = { r: 'Inter_400Regular', s: 'Jakarta_600SemiBold' };

interface Props {
  entry: ReportEntry;
  es: boolean;
  onDelete?: () => void;
  onToggleIncluded?: (included: boolean) => void;
  onOpenPhoto?: (url: string) => void;
}

export default function EntryCard({ entry, es, onDelete, onToggleIncluded, onOpenPhoto }: Props) {
  const kind = ENTRY_KINDS.find((k) => k.key === entry.kind) ?? ENTRY_KINDS[3];
  const when = new Date(entry.created_at).toLocaleString(es ? 'es-CO' : 'en-US', {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  });
  return (
    <View style={{
      backgroundColor: C.surface, borderRadius: 14, ...cardShadow, borderWidth: 1, borderColor: C.line,
      padding: 12, marginBottom: 10, opacity: entry.included ? 1 : 0.55,
    }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
        <View style={{ backgroundColor: `${kind.color}22`, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3, marginRight: 8 }}>
          <Text style={{ color: kind.color, fontSize: 11, fontFamily: F.s }}>{es ? kind.es : kind.en}</Text>
        </View>
        <Text style={{ flex: 1, color: C.textMuted, fontSize: 12, fontFamily: F.r }} numberOfLines={1}>
          {entry.author_name || '—'} · {when}
        </Text>
        {onDelete && (
          <TouchableOpacity onPress={onDelete} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Feather name="trash-2" size={16} color={C.danger} />
          </TouchableOpacity>
        )}
      </View>

      {!!entry.photo_url && (
        <TouchableOpacity activeOpacity={0.85} onPress={() => onOpenPhoto?.(entry.photo_url!)} style={{ marginBottom: entry.note ? 8 : 0 }}>
          <Image source={{ uri: entry.photo_url }} style={{ width: '100%', height: 190, borderRadius: 10, backgroundColor: C.surface2 }} resizeMode="cover" />
        </TouchableOpacity>
      )}
      {!!entry.photo_path && !entry.photo_url && (
        <View style={{ height: 60, borderRadius: 10, backgroundColor: C.surface2, alignItems: 'center', justifyContent: 'center', marginBottom: 8 }}>
          <Feather name="image" size={18} color={C.textMuted} />
        </View>
      )}
      {!!entry.note && <Text style={{ color: C.textPrimary, fontSize: 14, fontFamily: F.r, lineHeight: 20 }}>{entry.note}</Text>}

      {onToggleIncluded && (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10, paddingTop: 8, borderTopWidth: 1, borderTopColor: C.line }}>
          <Text style={{ color: C.textSecondary, fontSize: 12, fontFamily: F.r }}>
            {es ? 'Incluir en el PDF' : 'Include in PDF'}
          </Text>
          <Switch value={entry.included} onValueChange={onToggleIncluded} trackColor={{ true: C.accent, false: C.line }} />
        </View>
      )}
    </View>
  );
}
