import { Modal, View, Image, TouchableOpacity } from 'react-native';
import { Feather } from '@expo/vector-icons';

export default function PhotoViewer({ url, onClose }: { url: string | null; onClose: () => void }) {
  return (
    <Modal visible={!!url} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', justifyContent: 'center' }}>
        <TouchableOpacity onPress={onClose} style={{ position: 'absolute', top: 52, right: 20, zIndex: 2, padding: 8 }}>
          <Feather name="x" size={26} color="#FFF" />
        </TouchableOpacity>
        {!!url && <Image source={{ uri: url }} style={{ width: '100%', height: '80%' }} resizeMode="contain" />}
      </View>
    </Modal>
  );
}
