export interface DocRequirement {
  key: string;
  label: string;
  info?: string;
}

type Lang = 'en' | 'es';
type Raw = { key: string; en: [string, string]; es: [string, string] };

const pick = (docs: Raw[], lang: Lang): DocRequirement[] =>
  docs.map((d) => ({ key: d.key, label: d[lang][0], info: d[lang][1] }));

const USA_COMPANY: Raw[] = [
  { key: 'w9', en: ['W-9 Form (PDF)', 'Download blank W-9 from IRS.gov'], es: ['Formulario W-9 (PDF)', 'Descarga el W-9 en blanco desde IRS.gov'] },
  { key: 'insurance', en: ['Certificate of Insurance — General Liability min $1M (PDF)', 'Must show coverage dates and policy number'], es: ['Certificado de seguro — Responsabilidad civil general, mínimo $1M (PDF)', 'Debe mostrar las fechas de cobertura y el número de póliza'] },
  { key: 'business_license', en: ['Business License (PDF or image)', 'State or local business license'], es: ['Licencia comercial (PDF o imagen)', 'Licencia comercial estatal o local'] },
  { key: 'ein_letter', en: ['EIN Confirmation Letter (PDF)', 'CP-575 letter from IRS'], es: ['Carta de confirmación del EIN (PDF)', 'Carta CP-575 del IRS'] },
  { key: 'service_agreement', en: ['Signed Service Agreement (PDF)', 'Download template, sign, and upload'], es: ['Contrato de servicios firmado (PDF)', 'Descarga la plantilla, fírmala y súbela'] },
];

const USA_INDEPENDENT: Raw[] = [
  { key: 'w9', en: ['W-9 Form (PDF)', 'Download blank W-9 from IRS.gov'], es: ['Formulario W-9 (PDF)', 'Descarga el W-9 en blanco desde IRS.gov'] },
  { key: 'gov_id_front', en: ['Government-issued ID — Front (image)', "Driver's license, passport, or state ID"], es: ['Identificación oficial — Frente (imagen)', 'Licencia de conducir, pasaporte o ID estatal'] },
  { key: 'gov_id_back', en: ['Government-issued ID — Back (image)', ''], es: ['Identificación oficial — Reverso (imagen)', ''] },
  { key: 'background_check', en: ['Background Check Consent Form (PDF)', 'Download, sign, and upload'], es: ['Autorización de verificación de antecedentes (PDF)', 'Descarga, firma y sube'] },
  { key: 'contractor_agreement', en: ['Signed Independent Contractor Agreement (PDF)', 'Download template, sign, and upload'], es: ['Contrato de contratista independiente firmado (PDF)', 'Descarga la plantilla, fírmala y súbela'] },
];

const CO_COMPANY: Raw[] = [
  { key: 'rut', es: ['RUT — Registro Único Tributario (PDF)', 'Expedido por la DIAN, debe estar vigente'], en: ['RUT — Tax Registry (PDF)', 'Issued by the DIAN, must be current'] },
  { key: 'camara_comercio', es: ['Cámara de Comercio (PDF)', 'Vigencia no mayor a 90 días'], en: ['Chamber of Commerce certificate (PDF)', 'Issued within the last 90 days'] },
  { key: 'cedula_rep_front', es: ['Cédula Representante Legal — Frente (imagen)', ''], en: ['Legal Representative ID — Front (image)', ''] },
  { key: 'cedula_rep_back', es: ['Cédula Representante Legal — Reverso (imagen)', ''], en: ['Legal Representative ID — Back (image)', ''] },
  { key: 'cert_existencia', es: ['Certificado de Existencia y Representación Legal (PDF)', 'Expedido por Cámara de Comercio'], en: ['Certificate of Existence and Legal Representation (PDF)', 'Issued by the Chamber of Commerce'] },
  { key: 'poliza_rc', es: ['Póliza de Responsabilidad Civil Extracontractual (PDF)', 'Mínimo 50 SMMLV de cobertura'], en: ['Civil Liability Insurance Policy (PDF)', 'Minimum coverage of 50 SMMLV'] },
  { key: 'contrato_servicios', es: ['Contrato de Prestación de Servicios firmado (PDF)', 'Descarga la plantilla, firma y sube'], en: ['Signed Service Agreement (PDF)', 'Download the template, sign and upload'] },
];

const CO_INDEPENDENT: Raw[] = [
  { key: 'cedula_front', es: ['Cédula de Ciudadanía — Frente (imagen)', ''], en: ['National ID (Cédula) — Front (image)', ''] },
  { key: 'cedula_back', es: ['Cédula de Ciudadanía — Reverso (imagen)', ''], en: ['National ID (Cédula) — Back (image)', ''] },
  { key: 'rut_personal', es: ['RUT personal (PDF)', 'Expedido por la DIAN'], en: ['Personal RUT (PDF)', 'Issued by the DIAN'] },
  { key: 'antecedentes_judiciales', es: ['Certificado de Antecedentes Judiciales (PDF)', 'Expedido por la Policía Nacional, descarga en policia.gov.co'], en: ['Criminal Record Certificate (PDF)', 'Issued by the National Police, download at policia.gov.co'] },
  { key: 'antecedentes_disciplinarios', es: ['Certificado de Antecedentes Disciplinarios (PDF)', 'Expedido por la Procuraduría General, descarga en procuraduria.gov.co'], en: ['Disciplinary Record Certificate (PDF)', 'Issued by the Attorney General\'s Office (Procuraduría), download at procuraduria.gov.co'] },
  { key: 'antecedentes_fiscales', es: ['Certificado de Antecedentes Fiscales (PDF)', 'Expedido por la Contraloría General'], en: ['Fiscal Record Certificate (PDF)', 'Issued by the Comptroller General (Contraloría)'] },
  { key: 'contrato_prestacion', es: ['Contrato de Prestación de Servicios firmado (PDF)', 'Descarga la plantilla, firma y sube'], en: ['Signed Service Agreement (PDF)', 'Download the template, sign and upload'] },
];

export function getCompanyDocs(country: 'usa' | 'colombia', lang: Lang = 'es'): DocRequirement[] {
  return pick(country === 'colombia' ? CO_COMPANY : USA_COMPANY, lang);
}

export function getIndependentDocs(country: 'usa' | 'colombia', lang: Lang = 'es'): DocRequirement[] {
  return pick(country === 'colombia' ? CO_INDEPENDENT : USA_INDEPENDENT, lang);
}
