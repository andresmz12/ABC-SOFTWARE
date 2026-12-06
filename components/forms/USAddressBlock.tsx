import { View, Text } from 'react-native';
import Input from '@/components/ui/Input';
import SelectDropdown from '@/components/ui/SelectDropdown';
import { US_STATES } from '@/lib/countryData';
import { useLang } from '@/context/LanguageContext';

export interface USAddressValue {
  street: string;
  city: string;
  state: string;
  zip: string;
  county?: string;
}

interface Props {
  values: USAddressValue;
  onChange: (v: USAddressValue) => void;
  errors?: Partial<Record<keyof USAddressValue, string>>;
}

const stateOptions = US_STATES.map((s) => ({ label: s.name, value: s.code }));

export default function USAddressBlock({ values, onChange, errors }: Props) {
  const { lang } = useLang();
  const es = lang === 'es';
  const set = (field: keyof USAddressValue) => (val: string) =>
    onChange({ ...values, [field]: val });

  return (
    <View>
      <Input
        label={es ? 'Dirección' : 'Street Address'}

        value={values.street}
        onChangeText={set('street')}
        error={errors?.street}
      />
      <Input
        label={es ? 'Ciudad' : 'City'}
        value={values.city}
        onChangeText={set('city')}
        error={errors?.city}
      />
      <SelectDropdown
        label={es ? 'Estado' : 'State'}
        options={stateOptions}
        value={values.state}
        onChange={set('state')}
        placeholder={es ? 'Seleccionar estado...' : 'Select state...'}
        searchable
        error={errors?.state}
      />
      <Input
        label={es ? 'Código postal (ZIP)' : 'ZIP Code'}

        value={values.zip}
        onChangeText={set('zip')}
        keyboardType="number-pad"
        error={errors?.zip}
      />
      <Input
        label={es ? 'Condado (opcional)' : 'County (optional)'}

        value={values.county ?? ''}
        onChangeText={set('county')}
        error={errors?.county}
      />
    </View>
  );
}
