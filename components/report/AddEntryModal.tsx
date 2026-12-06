import { useState, useEffect } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, Modal, Image, ScrollView, ActivityIndicator,
  KeyboardAvoidingView, Platform,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { C } from '@/constants/theme';
import { ENTRY_KINDS, addEntry, pickPhotos, type PickedPhoto } from '@/lib/reportService';
import { notify } from '@/lib/dialog';
import type { EntryKind } from '@/types';

const F = { r: 'Inter_400Regular', s: 'Jakarta_600SemiBold', b: 'Jakarta_700Bold' };

interface Props {
  visible: boolean;
  jobId: string;
  es: boolean;
  authorId: string;
  authorName: string;
  authorRole: 'employee' | 'provider';
  defaultKind?: EntryKind;
  onClose: () => void;
  onSaved: () => void;
}

export default function AddEntryModal({ visible, jobId, es, authorId, authorName, authorRole, defaultKind, onClose, onSaved }: Props) {
  const [kind, setKind] = useState<EntryKind>(defaultKind ?? 'progress');
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const [progress, setProgress] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (visible) { setKind(defaultKind ?? 'progress'); setNote(''); setPhotos([]); setProgress(''); }
  }, [visible, defaultKind]);

  const pick = async (source: 'camera' | 'library') => {
    try {
      const picked = await pickPhotos(source);
      if (picked.length) setPhotos((prev) => [...prev, ...picked].slice(0, 40));
    } catch (e: any) {
      notify(
        es ? 'Permiso de cámara' : 'Camera permission',
        e.message === 'camera_denied'
          ? (es ? 'Activa el permiso de cámara en los ajustes de tu teléfono.' : 'Enable camera access in your phone settings.')
          : e.message,
      );
    }
  };

  const save = async () => {
    if ((kind === 'before' || kind === 'after') && photos.length === 0) {
      notify(es ? 'Toma o elige al menos una foto' : 'Take or choose at least one photo');
      return;
    }
    if (!note.trim() && photos.length === 0) {
      notify(es ? 'Agrega una foto o una nota' : 'Add a photo or a note');
      return;
    }
    setSaving(true);
    try {
      if (photos.length === 0) {
        await addEntry({ jobId, kind, note, photo: null, authorId, authorName, authorRole });
      } else {
        for (let i = 0; i < photos.length; i++) {
          setProgress(`${i + 1}/${photos.length}`);
          // the note goes with the first photo only
          await addEntry({ jobId, kind, note: i === 0 ? note : '', photo: photos[i], authorId, authorName, authorRole });
        }
      }
      onSaved();
      onClose();
    } catch (e: any) {
      notify(es ? 'No se pudo guardar' : 'Could not save', e.message);
    } finally {
      setSaving(false);
      setProgress('');
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: 'rgba(13,27,42,0.55)', justifyContent: 'flex-end' }}>
        <View style={{ backgroundColor: C.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 32, maxHeight: '92%' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
            <Text style={{ color: C.textPrimary, fontSize: 18, fontFamily: F.b }}>{es ? 'Agregar al reporte' : 'Add to report'}</Text>
            <TouchableOpacity onPress={onClose}><Feather name="x" size={22} color={C.textPrimary} /></TouchableOpacity>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled">
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 14 }}>
              {ENTRY_KINDS.map((k) => {
                const active = k.key === kind;
                return (
                  <TouchableOpacity
                    key={k.key} onPress={() => setKind(k.key)}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 20, marginRight: 8, backgroundColor: active ? k.color : C.surface2 }}
                  >
                    <Feather name={k.icon as any} size={13} color={active ? '#FFF' : C.textSecondary} />
                    <Text style={{ color: active ? '#FFF' : C.textSecondary, fontSize: 13, fontFamily: F.s }}>{es ? k.es : k.en}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {photos.length > 0 && (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                {photos.map((ph, i) => (
                  <View key={`${ph.uri}-${i}`} style={{ width: 88, height: 88 }}>
                    <Image source={{ uri: ph.uri }} style={{ width: 88, height: 88, borderRadius: 10 }} resizeMode="cover" />
                    <TouchableOpacity onPress={() => setPhotos((prev) => prev.filter((_, k) => k !== i))} style={{ position: 'absolute', top: 4, right: 4, backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 12, padding: 4 }}>
                      <Feather name="x" size={12} color="#FFF" />
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            )}
            <View style={{ flexDirection: 'row', gap: 10, marginBottom: 12 }}>
              {Platform.OS !== 'web' && (
                <TouchableOpacity onPress={() => pick('camera')} style={{ flex: 1, alignItems: 'center', paddingVertical: 14, borderRadius: 12, borderWidth: 1, borderColor: C.accent, borderStyle: 'dashed' }}>
                  <Feather name="camera" size={20} color={C.accent} />
                  <Text style={{ color: C.accent, fontSize: 13, fontFamily: F.s, marginTop: 4 }}>{photos.length ? (es ? 'Otra foto' : 'Another photo') : (es ? 'Tomar foto' : 'Take photo')}</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity onPress={() => pick('library')} style={{ flex: 1, alignItems: 'center', paddingVertical: 14, borderRadius: 12, borderWidth: 1, borderColor: C.line, borderStyle: 'dashed' }}>
                <Feather name="image" size={20} color={C.textSecondary} />
                <Text style={{ color: C.textSecondary, fontSize: 13, fontFamily: F.s, marginTop: 4 }}>{es ? 'Galería (varias)' : 'Gallery (many)'}</Text>
              </TouchableOpacity>
            </View>
            {photos.length > 0 && (
              <Text style={{ color: C.textMuted, fontSize: 12, fontFamily: F.r, marginBottom: 10 }}>
                {es ? `${photos.length} foto(s) seleccionada(s)` : `${photos.length} photo(s) selected`}
              </Text>
            )}

            <TextInput
              value={note} onChangeText={setNote} multiline maxLength={2000}

              placeholderTextColor={C.textMuted}
              style={{ borderWidth: 1, borderColor: C.line, borderRadius: 12, padding: 12, minHeight: 90, textAlignVertical: 'top', color: C.textPrimary, fontFamily: F.r, fontSize: 14, marginBottom: 14 }}
            />

            <TouchableOpacity onPress={save} disabled={saving} style={{ backgroundColor: C.accent, borderRadius: 12, paddingVertical: 14, alignItems: 'center', opacity: saving ? 0.6 : 1 }}>
              {saving ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><ActivityIndicator color="#FFF" /><Text style={{ color: '#FFF', fontFamily: F.s }}>{progress}</Text></View> : <Text style={{ color: '#FFF', fontFamily: F.s, fontSize: 15 }}>{photos.length > 1 ? (es ? `Guardar ${photos.length} fotos` : `Save ${photos.length} photos`) : (es ? 'Guardar' : 'Save')}</Text>}
            </TouchableOpacity>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
