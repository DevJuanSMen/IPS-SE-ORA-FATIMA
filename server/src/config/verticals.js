/**
 * Vertical definitions. A single codebase serves different clinic types; each
 * `organization.vertical` picks one of these presets, which drive UI terminology
 * and the default catalog seeded on provisioning. Per-org overrides live in
 * `organizations.config` (JSONB) and are merged on top of the preset.
 */

const VERTICALS = {
  medical: {
    label: 'Clínica / IPS',
    // Terminology shown in the UI. For the veterinary vertical the "patient" is the
    // pet and there is an additional "owner" (the GHL Contact).
    terms: {
      patient: 'Paciente',
      patients: 'Pacientes',
      owner: null,
      doctor: 'Doctor',
      specialty: 'Especialidad',
    },
    defaultServices: [
      'Laboratorio Clinico', 'Medicina Especializada', 'Ecografia', 'Radiografias',
      'Fisioterapia', 'Odontologia', 'Enfermeria', 'Medicina General',
    ],
    defaultEntities: ['PARTICULAR', 'ARL', 'SOAT', 'MEDICINA PREPAGADA'],
  },

  veterinary: {
    label: 'Veterinaria',
    terms: {
      patient: 'Mascota',
      patients: 'Mascotas',
      owner: 'Dueño',
      doctor: 'Veterinario',
      specialty: 'Servicio',
    },
    defaultServices: [
      'Consulta General', 'Vacunación', 'Desparasitación', 'Cirugía',
      'Peluquería', 'Laboratorio', 'Imagenología', 'Urgencias',
    ],
    defaultEntities: ['PARTICULAR', 'SEGURO MASCOTA'],
  },
};

const DEFAULT_VERTICAL = 'medical';

function getVertical(name) {
  return VERTICALS[name] || VERTICALS[DEFAULT_VERTICAL];
}

function isValidVertical(name) {
  return Object.prototype.hasOwnProperty.call(VERTICALS, name);
}

module.exports = { VERTICALS, DEFAULT_VERTICAL, getVertical, isValidVertical };
