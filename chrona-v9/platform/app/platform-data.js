(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.ChronaPlatformData = factory();
  }
}(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const CORE_BIOMARKER_COUNT = 31;

  const SYSTEM_DEFINITIONS = {
    metabolic: {
      publicLabel: "Azúcar y energía",
      label: "Metabólico",
      description: "Resultados relacionados con la glucosa y el uso de energía."
    },
    immune_inflammatory: {
      publicLabel: "Defensas e inflamación",
      publicLabelLines: ["Defensas e", "inflamación"],
      label: "Inmune e inflamatorio",
      description: "Resultados de las células de defensa y de la inflamación."
    },
    hematological: {
      publicLabel: "Células de la sangre",
      publicLabelLines: ["Células de", "la sangre"],
      label: "Hematológico",
      description: "Cantidad, tamaño y otras características de las células de la sangre."
    },
    renal: {
      publicLabel: "Riñones",
      label: "Renal",
      description: "Resultados relacionados con la filtración de los riñones y las sales en la sangre."
    },
    hepatic: {
      publicLabel: "Hígado",
      label: "Hepático",
      description: "Proteínas, enzimas y otras sustancias relacionadas con el hígado."
    },
    cardiometabolic: {
      publicLabel: "Corazón y metabolismo",
      publicLabelLines: ["Corazón y", "metabolismo"],
      label: "Cardiometabólico",
      description: "Glucosa, inflamación y grasas en la sangre, vistas en conjunto."
    }
  };

  const SEX_DIFFERENCE_BADGE = "Distribución diferenciada por sexo";
  const SEX_DIFFERENCE_EVIDENCE = {
    badge: SEX_DIFFERENCE_BADGE,
    basis: "Diferencia señalada en el brief de producto y observable en las referencias empíricas estratificadas por edad y sexo.",
    sourceIds: ["product_brief_gender", "local_age_sex_quantiles"]
  };

  function biomarker(label, unit, primarySystem, description, options) {
    const settings = options || {};
    const systems = Array.from(new Set([primarySystem].concat(settings.systems || [])));
    return {
      label: label,
      unit: unit,
      primarySystem: primarySystem,
      systems: systems,
      description: description,
      markedSexDifference: Boolean(settings.markedSexDifference),
      sexDifference: settings.markedSexDifference ? Object.assign({}, SEX_DIFFERENCE_EVIDENCE) : null,
      referenceAvailability: settings.referenceAvailability || {
        female: true,
        male: true,
        note: null
      }
    };
  }

  const BIOMARKERS = {
    albumin: biomarker(
      "Albúmina",
      "g/dL",
      "hepatic",
      "Proteína producida principalmente por el hígado que participa en el transporte de sustancias y el equilibrio de líquidos."
    ),
    creatinine: biomarker(
      "Creatinina",
      "mg/dL",
      "renal",
      "Producto del metabolismo muscular que aporta contexto sobre la filtración renal.",
      { markedSexDifference: true }
    ),
    bun: biomarker(
      "Nitrógeno ureico",
      "mg/dL",
      "renal",
      "Cantidad de nitrógeno proveniente de la urea, un producto del procesamiento de proteínas."
    ),
    uric_acid: biomarker(
      "Ácido úrico",
      "mg/dL",
      "renal",
      "Producto del metabolismo de purinas que circula en sangre y se elimina principalmente por los riñones.",
      { systems: ["metabolic"], markedSexDifference: true }
    ),
    calcium: biomarker(
      "Calcio",
      "mg/dL",
      "renal",
      "Mineral circulante relacionado con huesos, contracción muscular, señalización celular y otros procesos."
    ),
    phosphorus: biomarker(
      "Fósforo",
      "mg/dL",
      "renal",
      "Mineral que participa en la estructura ósea, la energía celular y el equilibrio mineral."
    ),
    sodium: biomarker(
      "Sodio",
      "mmol/L",
      "renal",
      "Electrolito que participa en el equilibrio de líquidos y en la función nerviosa y muscular."
    ),
    potassium: biomarker(
      "Potasio",
      "mmol/L",
      "renal",
      "Electrolito relevante para la actividad muscular, nerviosa y cardíaca."
    ),
    chloride: biomarker(
      "Cloro",
      "mmol/L",
      "renal",
      "Electrolito que acompaña el balance de líquidos y el equilibrio ácido-base.",
      {
        referenceAvailability: {
          female: true,
          male: false,
          note: "La referencia masculina disponible presenta una incompatibilidad de origen y no se utiliza."
        }
      }
    ),
    alt: biomarker(
      "ALT",
      "U/L",
      "hepatic",
      "Enzima presente en mayor proporción en el hígado que aporta contexto sobre sus células.",
      { markedSexDifference: true }
    ),
    ast: biomarker(
      "AST",
      "U/L",
      "hepatic",
      "Enzima presente en hígado, músculo y otros tejidos que se interpreta junto con otros resultados."
    ),
    ggt: biomarker(
      "GGT",
      "U/L",
      "hepatic",
      "Enzima relacionada con el sistema hepatobiliar y el metabolismo de distintas sustancias.",
      { markedSexDifference: true }
    ),
    alkaline_phosphatase: biomarker(
      "Fosfatasa alcalina",
      "U/L",
      "hepatic",
      "Enzima proveniente principalmente de hígado y hueso cuyo origen requiere contexto."
    ),
    bilirubin: biomarker(
      "Bilirrubina",
      "mg/dL",
      "hepatic",
      "Pigmento formado al recambiar glóbulos rojos y procesado por el hígado."
    ),
    wbc: biomarker(
      "Leucocitos",
      "10^3 cells/uL",
      "immune_inflammatory",
      "Recuento total de células sanguíneas que participan en la respuesta inmune."
    ),
    lymphocyte_pct: biomarker(
      "Linfocitos",
      "%",
      "immune_inflammatory",
      "Proporción de leucocitos correspondiente a linfocitos, células de la respuesta inmune."
    ),
    monocyte_pct: biomarker(
      "Monocitos",
      "%",
      "immune_inflammatory",
      "Proporción de leucocitos correspondiente a monocitos, células que participan en la respuesta inmune."
    ),
    neutrophil_pct: biomarker(
      "Neutrófilos",
      "%",
      "immune_inflammatory",
      "Proporción de leucocitos correspondiente a neutrófilos, células de respuesta rápida."
    ),
    rbc: biomarker(
      "Eritrocitos",
      "10^6 cells/uL",
      "hematological",
      "Recuento de glóbulos rojos, las células que transportan oxígeno mediante la hemoglobina."
    ),
    hemoglobin: biomarker(
      "Hemoglobina",
      "g/dL",
      "hematological",
      "Concentración de la proteína de los glóbulos rojos que transporta oxígeno.",
      { markedSexDifference: true }
    ),
    hematocrit: biomarker(
      "Hematocrito",
      "%",
      "hematological",
      "Porcentaje del volumen sanguíneo ocupado por glóbulos rojos."
    ),
    mcv: biomarker(
      "VCM",
      "fL",
      "hematological",
      "Volumen medio de los glóbulos rojos."
    ),
    rdw: biomarker(
      "RDW",
      "%",
      "hematological",
      "Medida de cuánto varía el tamaño de los glóbulos rojos."
    ),
    platelets: biomarker(
      "Plaquetas",
      "10^3 cells/uL",
      "hematological",
      "Recuento de fragmentos celulares que participan en la coagulación."
    ),
    hba1c: biomarker(
      "HbA1c",
      "%",
      "metabolic",
      "Proporción de hemoglobina unida a glucosa, relacionada con la exposición promedio de los meses recientes.",
      { systems: ["cardiometabolic"] }
    ),
    glucose: biomarker(
      "Glucosa",
      "mg/dL",
      "metabolic",
      "Concentración de glucosa en la muestra; su lectura depende, entre otros factores, de las condiciones de toma.",
      { systems: ["cardiometabolic"] }
    ),
    hdl: biomarker(
      "Colesterol HDL",
      "mg/dL",
      "cardiometabolic",
      "Colesterol transportado por lipoproteínas de alta densidad, interpretado dentro del patrón lipídico.",
      { systems: ["metabolic"], markedSexDifference: true }
    ),
    total_cholesterol: biomarker(
      "Colesterol total",
      "mg/dL",
      "cardiometabolic",
      "Cantidad total de colesterol medida entre sus distintas fracciones circulantes."
    ),
    ldl: biomarker(
      "Colesterol LDL",
      "mg/dL",
      "cardiometabolic",
      "Colesterol transportado por lipoproteínas de baja densidad, interpretado junto con el resto del perfil."
    ),
    triglycerides: biomarker(
      "Triglicéridos",
      "mg/dL",
      "cardiometabolic",
      "Grasas circulantes relacionadas con el transporte y almacenamiento de energía.",
      { systems: ["metabolic"] }
    ),
    crp: biomarker(
      "Proteína C reactiva",
      "mg/dL",
      "immune_inflammatory",
      "Proteína cuya concentración puede variar en contextos inflamatorios y que requiere interpretación conjunta.",
      { systems: ["cardiometabolic"] }
    )
  };

  const AUDITED_SYSTEM_BIOMARKERS = {
    metabolic: ["glucose", "hba1c", "triglycerides", "hdl", "uric_acid"],
    immune_inflammatory: ["crp", "wbc", "lymphocyte_pct", "neutrophil_pct", "monocyte_pct"],
    hematological: ["rbc", "hemoglobin", "hematocrit", "mcv", "rdw", "platelets"],
    renal: ["creatinine", "bun", "sodium", "potassium", "chloride", "calcium", "phosphorus", "uric_acid"],
    hepatic: ["albumin", "alt", "ast", "ggt", "alkaline_phosphatase", "bilirubin"],
    cardiometabolic: ["glucose", "hba1c", "hdl", "ldl", "total_cholesterol", "triglycerides", "crp"]
  };

  const SYSTEMS = Object.keys(SYSTEM_DEFINITIONS).reduce(function (result, systemId) {
    result[systemId] = Object.assign({}, SYSTEM_DEFINITIONS[systemId], {
      id: systemId,
      biomarkerKeys: AUDITED_SYSTEM_BIOMARKERS[systemId].slice()
    });
    return result;
  }, {});

  const CONTEXTUAL_EXTRAS = {
    ferritin: {
      label: "Ferritina",
      unit: "ng/mL",
      system: "hematological",
      core: false,
      description: "Proteína asociada al almacenamiento de hierro que puede aportar contexto complementario."
    }
  };

  const PHYSIOLOGICAL_CONTEXTS = {
    menstrual_cycle: {
      label: "Fase del ciclo menstrual",
      summary: "La fase del ciclo y el sangrado pueden ayudar a leer los resultados de células de la sangre y de inflamación.",
      affectedBiomarkers: ["rbc", "hemoglobin", "hematocrit", "platelets", "crp"],
      contextualExtras: ["ferritin"],
      annotationOnly: true,
      calculationEffect: "none"
    },
    hormonal_contraception: {
      label: "Anticoncepción hormonal",
      summary: "El tipo y el tiempo de uso pueden ayudar a leer los resultados de colesterol, triglicéridos, inflamación e hígado.",
      affectedBiomarkers: ["hdl", "ldl", "total_cholesterol", "triglycerides", "crp", "ggt"],
      contextualExtras: [],
      annotationOnly: true,
      calculationEffect: "none"
    },
    pregnancy_postpartum: {
      label: "Embarazo o posparto",
      summary: "En este periodo cambian el volumen de sangre y el metabolismo, y con ellos varios resultados de laboratorio.",
      affectedBiomarkers: [
        "albumin", "alkaline_phosphatase", "wbc", "rbc", "hemoglobin", "hematocrit",
        "platelets", "glucose", "hdl", "total_cholesterol", "triglycerides", "crp"
      ],
      contextualExtras: ["ferritin"],
      annotationOnly: true,
      calculationEffect: "none"
    },
    perimenopause: {
      label: "Perimenopausia",
      summary: "Los cambios hormonales de esta etapa pueden ayudar a leer los resultados de azúcar, colesterol y triglicéridos.",
      affectedBiomarkers: ["hba1c", "glucose", "uric_acid", "hdl", "ldl", "total_cholesterol", "triglycerides"],
      contextualExtras: [],
      annotationOnly: true,
      calculationEffect: "none"
    },
    menopause: {
      label: "Menopausia",
      summary: "Esta etapa puede ser importante al leer los resultados de células de la sangre, azúcar, colesterol y triglicéridos.",
      affectedBiomarkers: [
        "hemoglobin", "hematocrit", "hba1c", "glucose", "uric_acid",
        "hdl", "ldl", "total_cholesterol", "triglycerides"
      ],
      contextualExtras: ["ferritin"],
      annotationOnly: true,
      calculationEffect: "none"
    },
    hormone_therapy: {
      label: "Terapia hormonal",
      summary: "La vía, el tipo y el tiempo de uso pueden ayudar a leer los resultados de colesterol, triglicéridos, inflamación e hígado.",
      affectedBiomarkers: ["hdl", "ldl", "total_cholesterol", "triglycerides", "crp", "ggt"],
      contextualExtras: [],
      annotationOnly: true,
      calculationEffect: "none"
    }
  };

  const TRAJECTORY_NOTICE = "Escenarios no predictivos. Ilustran relaciones descritas en literatura poblacional; no representan un resultado individual esperado ni cuantifican cambios.";

  const TRAJECTORY_SCENARIOS = [
    {
      id: "sleep",
      label: "Sueño",
      direction: "La regularidad y duración del sueño se estudian en relación con marcadores metabólicos e inflamatorios.",
      biomarkerKeys: ["glucose", "hba1c", "crp"],
      evidenceFrame: "Asociación poblacional; la dirección y relevancia varían según el contexto.",
      magnitude: null
    },
    {
      id: "nutrition",
      label: "Nutrición",
      direction: "Los patrones de alimentación se estudian en relación con marcadores metabólicos, lipídicos y hepáticos.",
      biomarkerKeys: ["glucose", "hba1c", "hdl", "ldl", "triglycerides", "alt", "ggt"],
      evidenceFrame: "Asociación poblacional; no expresa un cambio individual esperado.",
      magnitude: null
    },
    {
      id: "movement",
      label: "Movimiento",
      direction: "El movimiento habitual se estudia en relación con marcadores metabólicos, lipídicos e inflamatorios.",
      biomarkerKeys: ["glucose", "hba1c", "hdl", "triglycerides", "crp"],
      evidenceFrame: "Asociación poblacional; depende de frecuencia, contexto y punto de partida.",
      magnitude: null
    },
    {
      id: "stress",
      label: "Estrés",
      direction: "El estrés sostenido y su contexto se estudian en relación con señales metabólicas e inflamatorias.",
      biomarkerKeys: ["glucose", "hba1c", "crp", "wbc"],
      evidenceFrame: "Asociación poblacional con múltiples factores que pueden intervenir.",
      magnitude: null
    },
    {
      id: "professional_followup",
      label: "Seguimiento profesional",
      direction: "La revisión seriada permite conversar sobre cambios entre mediciones junto con antecedentes y condiciones de toma.",
      biomarkerKeys: [],
      evidenceFrame: "Escenario de observación y conversación; no estima una respuesta futura.",
      magnitude: null
    }
  ];

  const CONSULTATION_QUESTIONS = [
    "¿Cuáles de estos resultados conviene revisar según mis antecedentes de salud?",
    "¿Algo del día del examen, como el ayuno, el ejercicio, un medicamento o una enfermedad reciente, pudo cambiar estos valores?",
    "¿Mi situación actual, como un embarazo, el ciclo menstrual o un tratamiento hormonal, cambia la lectura de algún resultado?",
    "¿Hay resultados que conviene mirar juntos?",
    "¿Conviene repetir algún examen más adelante?",
    "¿Falta algún examen o dato para entender mejor mis resultados?"
  ];

  const SOURCES = {
    product_brief_gender: {
      kind: "product_requirement",
      title: "CHRONA Plataforma Demo v3, sección 3.1",
      note: "Define los biomarcadores que deben mostrar una diferencia marcada por sexo."
    },
    local_age_sex_quantiles: {
      kind: "local_dataset",
      title: "Anclas cuantílicas empíricas por edad y sexo",
      path: "../backend/reference_ranges.json",
      note: "Fuente local de unidades, disponibilidad y distribuciones poblacionales."
    }
  };

  const CSV_METADATA_COLUMNS = ["age_years", "sex", "lab_date", "context_flags"];
  const BIOMARKER_KEYS = Object.keys(BIOMARKERS);
  const CSV_COLUMNS = CSV_METADATA_COLUMNS.concat(BIOMARKER_KEYS);

  const IMPORT_TEMPLATES = {
    csv: {
      filename: "chrona_biomarcadores.csv",
      columns: CSV_COLUMNS.slice(),
      metadataColumns: CSV_METADATA_COLUMNS.slice(),
      biomarkerColumns: BIOMARKER_KEYS.slice(),
      unitsByField: BIOMARKER_KEYS.reduce(function (result, key) {
        result[key] = BIOMARKERS[key].unit;
        return result;
      }, {}),
      note: "Completa valores en las unidades canónicas indicadas. Cada campo se revisa y confirma antes de entrar al análisis."
    },
    json: {
      filename: "chrona_biomarcadores.json",
      schemaVersion: "chrona-import-v1",
      note: "Los campos parten sin confirmar y requieren revisión explícita."
    }
  };

  function deepFreeze(value) {
    if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
    Object.getOwnPropertyNames(value).forEach(function (key) {
      deepFreeze(value[key]);
    });
    return Object.freeze(value);
  }

  function getBiomarker(key) {
    return Object.prototype.hasOwnProperty.call(BIOMARKERS, key) ? BIOMARKERS[key] : null;
  }

  function listBiomarkers() {
    return BIOMARKER_KEYS.map(function (key) {
      return Object.assign({ key: key }, BIOMARKERS[key]);
    });
  }

  function biomarkersForSystem(systemId) {
    if (!Object.prototype.hasOwnProperty.call(SYSTEMS, systemId)) return [];
    return SYSTEMS[systemId].biomarkerKeys.map(function (key) {
      return Object.assign({ key: key }, BIOMARKERS[key]);
    });
  }

  function normalizeContextFlags(flags) {
    if (!Array.isArray(flags)) return [];
    return Array.from(new Set(flags.filter(function (flag) {
      return Object.prototype.hasOwnProperty.call(PHYSIOLOGICAL_CONTEXTS, flag);
    })));
  }

  function contextAnnotations(flags) {
    return normalizeContextFlags(flags).map(function (id) {
      const context = PHYSIOLOGICAL_CONTEXTS[id];
      return {
        id: id,
        label: context.label,
        summary: context.summary,
        affectedBiomarkers: context.affectedBiomarkers.slice(),
        contextualExtras: context.contextualExtras.slice(),
        annotationOnly: true,
        calculationEffect: "none"
      };
    });
  }

  function buildCsvTemplate() {
    const header = CSV_COLUMNS.join(",");
    const blankRow = CSV_COLUMNS.map(function () { return ""; }).join(",");
    return header + "\n" + blankRow + "\n";
  }

  function buildJsonTemplateObject() {
    const biomarkers = BIOMARKER_KEYS.reduce(function (result, key) {
      result[key] = {
        value: null,
        unit: BIOMARKERS[key].unit,
        source: "json",
        confirmed: false
      };
      return result;
    }, {});

    return {
      schemaVersion: IMPORT_TEMPLATES.json.schemaVersion,
      profile: {
        ageYears: null,
        sex: "",
        labDate: "",
        contextFlags: []
      },
      biomarkers: biomarkers
    };
  }

  function buildJsonTemplate(space) {
    const indentation = typeof space === "number" ? space : 2;
    return JSON.stringify(buildJsonTemplateObject(), null, indentation) + "\n";
  }

  /* ==========================================================================
     CONTENIDO EDUCATIVO POR BIOMARCADOR — Demo 5.2, Paso 4
     --------------------------------------------------------------------------
     TODO este bloque es contenido NUEVO, redactado en lenguaje llano y de forma
     deliberadamente conservadora: sin cifras, sin umbrales, sin afirmaciones
     causales y sin lenguaje de diagnóstico.

     Está marcado needs_clinical_review: true en cada entrada. Es borrador para
     que un profesional clínico lo audite; NO debe presentarse como validado.

     Las secciones "Tu resultado" y el percentil NO viven aquí: se calculan a
     partir de los datos reales del análisis activo y por eso no se marcan para
     revisión (son cálculo, no interpretación clínica nueva).
     ========================================================================== */

  const EDUCATION_NOT_MEANING_BASE =
    "Un percentil describe dónde cae tu valor dentro de una población de tu misma " +
    "edad y sexo. No es un diagnóstico, no establece una causa y no indica ninguna " +
    "conducta. Un solo biomarcador, por sí solo, no determina nada.";

  function education(whatIs, whyMatters, connects, related, notMeaning) {
    return {
      whatIs: whatIs,
      whyMatters: whyMatters,
      connects: connects,
      related: related || [],
      notMeaning: notMeaning || null,
      notMeaningBase: EDUCATION_NOT_MEANING_BASE,
      needs_clinical_review: true
    };
  }

  const BIOMARKER_EDUCATION = {
    albumin: education(
      "Es la proteína más abundante de la sangre y la produce principalmente el hígado.",
      "Aporta contexto sobre cómo está trabajando el hígado y sobre el estado general de nutrición e hidratación.",
      "Se lee junto a las enzimas y pigmentos hepáticos. Su valor también se mueve con el grado de hidratación del momento.",
      ["alt", "ast", "alkaline_phosphatase", "bilirubin"]
    ),
    creatinine: education(
      "Es un residuo que dejan los músculos al usar energía. Los riñones lo filtran y lo eliminan por la orina.",
      "Es uno de los marcadores más usados para describir cómo están filtrando los riñones.",
      "Se interpreta junto al nitrógeno ureico y a los electrolitos.",
      ["bun", "uric_acid", "sodium", "potassium"],
      "Depende bastante de la masa muscular, por eso su distribución poblacional difiere entre hombres y mujeres."
    ),
    bun: education(
      "Mide el nitrógeno que proviene de la urea, el residuo que queda cuando el cuerpo procesa proteínas.",
      "Junto con la creatinina ayuda a describir el trabajo de filtración del riñón.",
      "Se lee en conjunto con la creatinina y el ácido úrico.",
      ["creatinine", "uric_acid", "albumin"],
      "También refleja la hidratación y la cantidad de proteína de la dieta reciente, no solo la función renal."
    ),
    uric_acid: education(
      "Es el producto final de la degradación de unas moléculas llamadas purinas, presentes en muchas células y alimentos.",
      "Se observa junto a marcadores renales y metabólicos, porque su eliminación depende del riñón y su producción del metabolismo.",
      "Conecta el sistema renal con el metabólico.",
      ["creatinine", "bun", "triglycerides", "glucose"],
      "Su distribución poblacional difiere entre hombres y mujeres."
    ),
    calcium: education(
      "Mineral que circula en la sangre y participa en los huesos, la contracción muscular y las señales entre células.",
      "Su nivel en sangre está regulado de forma muy estrecha por varios órganos, así que aporta contexto sobre ese equilibrio.",
      "Se lee junto al fósforo y a la fosfatasa alcalina, que comparten esa regulación.",
      ["phosphorus", "albumin", "alkaline_phosphatase"],
      "El calcio de la sangre no describe por sí mismo el estado del hueso."
    ),
    phosphorus: education(
      "Mineral que trabaja junto al calcio en los huesos y en el manejo de energía dentro de las células.",
      "Se regula de forma coordinada con el calcio, con participación del riñón.",
      "Casi nunca se lee solo: acompaña al calcio y a los marcadores renales.",
      ["calcium", "creatinine", "alkaline_phosphatase"]
    ),
    sodium: education(
      "Es el principal electrolito del líquido que rodea a las células y ayuda a mantener el volumen de agua del cuerpo.",
      "Su valor describe el equilibrio entre agua y sales, algo que el riñón ajusta permanentemente.",
      "Se interpreta junto al potasio y al cloro.",
      ["potassium", "chloride", "creatinine"]
    ),
    potassium: education(
      "Electrolito que se encuentra sobre todo dentro de las células y participa en la actividad muscular y nerviosa.",
      "El cuerpo lo mantiene dentro de un margen estrecho, así que su posición aporta contexto sobre ese control.",
      "Se observa junto a los otros electrolitos y a los marcadores renales.",
      ["sodium", "chloride", "creatinine"],
      "La forma de tomar y procesar la muestra puede afectar el resultado; conviene comentarlo con tu profesional."
    ),
    chloride: education(
      "Electrolito que acompaña al sodio y ayuda a mantener el equilibrio de líquidos y la acidez de la sangre.",
      "Aporta una pieza más al cuadro del equilibrio hidroelectrolítico.",
      "Rara vez se lee solo: acompaña al sodio y al potasio.",
      ["sodium", "potassium"]
    ),
    alt: education(
      "Enzima que está presente sobre todo en las células del hígado.",
      "Es uno de los marcadores habituales para describir el contexto hepático.",
      "Se lee junto a AST, GGT y fosfatasa alcalina; la relación entre ellas aporta más contexto que cada una por separado.",
      ["ast", "ggt", "alkaline_phosphatase", "bilirubin"],
      "Su distribución poblacional difiere entre hombres y mujeres."
    ),
    ast: education(
      "Enzima presente en el hígado, pero también en el músculo y en otros tejidos.",
      "Como viene de más de un tejido, cobra sentido al leerla junto a ALT.",
      "Forma pareja con ALT dentro del panel hepático.",
      ["alt", "ggt", "bilirubin"],
      "Un valor alto no señala por sí solo al hígado, porque el músculo también aporta esta enzima."
    ),
    ggt: education(
      "Enzima relacionada con las vías biliares y con el procesamiento de sustancias en el hígado.",
      "Aporta contexto adicional cuando se están observando otras enzimas hepáticas.",
      "Se lee junto a ALT, AST y fosfatasa alcalina.",
      ["alt", "ast", "alkaline_phosphatase", "bilirubin"],
      "Su distribución poblacional difiere entre hombres y mujeres."
    ),
    alkaline_phosphatase: education(
      "Enzima presente en el hígado y las vías biliares, y también en el hueso.",
      "Al provenir de más de un tejido, aporta contexto tanto hepático como óseo.",
      "Se interpreta junto a las otras enzimas hepáticas y junto al calcio y el fósforo.",
      ["ggt", "bilirubin", "calcium", "phosphorus"],
      "Por sí sola no distingue si el origen es hepático u óseo."
    ),
    bilirubin: education(
      "Pigmento amarillo que se forma cuando el cuerpo recicla glóbulos rojos viejos. El hígado lo procesa y lo elimina.",
      "Describe a la vez el reciclaje de glóbulos rojos y la capacidad del hígado de procesarlo.",
      "Es uno de los pocos marcadores que conecta directamente el sistema hepático con el hematológico.",
      ["alt", "ast", "hemoglobin", "rbc"]
    ),
    wbc: education(
      "Son las células de defensa de la sangre. Este recuento total agrupa varios tipos distintos.",
      "Da una mirada general a la actividad del sistema inmune.",
      "El detalle está en los porcentajes de cada tipo: neutrófilos, linfocitos y monocitos.",
      ["neutrophil_pct", "lymphocyte_pct", "monocyte_pct", "crp"],
      "Es un total: no dice qué tipo de célula está aportando la diferencia."
    ),
    lymphocyte_pct: education(
      "Porcentaje de los leucocitos que corresponde a linfocitos, las células ligadas a la memoria inmunitaria.",
      "Su proporción respecto de los otros tipos aporta contexto sobre el estado del sistema inmune.",
      "Se lee junto a neutrófilos y monocitos: los tres porcentajes se reparten el mismo total.",
      ["wbc", "neutrophil_pct", "monocyte_pct"],
      "Al ser un porcentaje, puede moverse simplemente porque cambió otro tipo de célula."
    ),
    monocyte_pct: education(
      "Porcentaje de los leucocitos que corresponde a monocitos, células que limpian restos y participan en la respuesta inflamatoria.",
      "Completa el reparto de los tipos de células de defensa.",
      "Se lee como parte del conjunto, nunca de forma aislada.",
      ["wbc", "neutrophil_pct", "lymphocyte_pct", "crp"],
      "Al ser un porcentaje, puede moverse porque cambió otro tipo de célula."
    ),
    neutrophil_pct: education(
      "Porcentaje de los leucocitos que corresponde a neutrófilos, el tipo más abundante y de respuesta más rápida.",
      "Junto con los linfocitos define el reparto principal de las células de defensa.",
      "Se observa junto al recuento total de leucocitos y a la proteína C reactiva.",
      ["wbc", "lymphocyte_pct", "monocyte_pct", "crp"],
      "Al ser un porcentaje, puede moverse porque cambió otro tipo de célula."
    ),
    rbc: education(
      "Cantidad de glóbulos rojos, las células que transportan oxígeno por el cuerpo.",
      "Es la base del hemograma y describe, junto a otros, la capacidad de transporte de oxígeno.",
      "Se lee junto a hemoglobina, hematocrito, VCM y RDW: todos describen el mismo grupo de células desde ángulos distintos.",
      ["hemoglobin", "hematocrit", "mcv", "rdw"]
    ),
    hemoglobin: education(
      "Es la proteína que va dentro de los glóbulos rojos, se une al oxígeno y lo lleva a los tejidos.",
      "Es el marcador más usado del hemograma para describir el transporte de oxígeno.",
      "Se interpreta junto a eritrocitos, hematocrito, VCM y RDW.",
      ["rbc", "hematocrit", "mcv", "rdw"],
      "Su distribución poblacional difiere de forma marcada entre hombres y mujeres, por eso la referencia por sexo es imprescindible."
    ),
    hematocrit: education(
      "Proporción del volumen de la sangre que está ocupada por glóbulos rojos.",
      "Acompaña a la hemoglobina y a los eritrocitos describiendo lo mismo desde otro ángulo.",
      "Se mueve junto a hemoglobina y eritrocitos.",
      ["hemoglobin", "rbc", "mcv"],
      "También refleja el grado de hidratación del momento de la toma."
    ),
    mcv: education(
      "Tamaño promedio de los glóbulos rojos.",
      "Ayuda a caracterizar de qué tipo es la variación cuando la hemoglobina se aleja de su referencia.",
      "Forma pareja con RDW: uno describe el tamaño promedio y el otro qué tan parejo es.",
      ["hemoglobin", "rbc", "rdw", "hematocrit"]
    ),
    rdw: education(
      "Mide cuánta diferencia de tamaño hay entre unos glóbulos rojos y otros.",
      "Complementa al VCM aportando la dispersión, no el promedio.",
      "Se lee junto al VCM y a la hemoglobina.",
      ["mcv", "hemoglobin", "rbc"]
    ),
    platelets: education(
      "Fragmentos celulares que participan en la formación de coágulos.",
      "Forman parte del hemograma y aportan contexto sobre la producción de células en la médula ósea.",
      "Se observan junto al resto del hemograma.",
      ["wbc", "rbc", "hemoglobin"],
      "El recuento puede variar por la forma de procesar la muestra."
    ),
    hba1c: education(
      "Indica qué proporción de la hemoglobina lleva glucosa adherida. Refleja un promedio de varias semanas.",
      "A diferencia de la glucosa en ayunas, no depende de lo que se comió ese día.",
      "Se lee junto a la glucosa y al perfil lipídico.",
      ["glucose", "triglycerides", "hemoglobin"],
      "Como se apoya en la hemoglobina, situaciones que afecten a los glóbulos rojos pueden influir en su lectura."
    ),
    glucose: education(
      "Azúcar que circula en la sangre y que las células usan como fuente principal de energía.",
      "Describe el manejo de energía en el momento de la toma.",
      "Se lee junto a HbA1c, que aporta la mirada de varias semanas.",
      ["hba1c", "triglycerides", "crp"],
      "Es una foto puntual: depende del ayuno y de la última comida."
    ),
    hdl: education(
      "Una de las partículas que transporta colesterol en la sangre, en dirección de retorno hacia el hígado.",
      "Es una de las piezas del perfil lipídico y aporta contexto cardiometabólico.",
      "Solo cobra sentido dentro del perfil lipídico completo.",
      ["ldl", "total_cholesterol", "triglycerides"],
      "Su distribución poblacional difiere entre hombres y mujeres."
    ),
    total_cholesterol: education(
      "Suma del colesterol transportado por todas las partículas de la sangre.",
      "Da una visión de conjunto del perfil lipídico.",
      "Por sí solo dice poco: cobra sentido al mirarlo junto a HDL, LDL y triglicéridos.",
      ["hdl", "ldl", "triglycerides"],
      "Es un total, así que dos personas con el mismo valor pueden tener repartos muy distintos."
    ),
    ldl: education(
      "Partícula que lleva colesterol desde el hígado hacia los tejidos.",
      "Es uno de los componentes centrales del perfil lipídico.",
      "Se lee junto a HDL, colesterol total y triglicéridos.",
      ["hdl", "total_cholesterol", "triglycerides"],
      "En muchos laboratorios no se mide directamente, sino que se calcula a partir de los otros lípidos."
    ),
    triglycerides: education(
      "Tipo de grasa que circula en la sangre y que el cuerpo usa o almacena como reserva de energía.",
      "Conecta el perfil lipídico con el manejo de la glucosa.",
      "Se observa junto al resto de los lípidos y junto a glucosa y HbA1c.",
      ["hdl", "ldl", "glucose", "hba1c"],
      "Es sensible al ayuno previo, así que conviene saber cuántas horas hubo antes de la toma."
    ),
    crp: education(
      "Proteína que el hígado libera cuando hay actividad inflamatoria en alguna parte del cuerpo.",
      "Es un marcador general de inflamación.",
      "Se lee junto al recuento de leucocitos y a sus porcentajes, y aporta contexto al cuadro metabólico.",
      ["wbc", "neutrophil_pct", "glucose", "triglycerides"],
      "Indica que algo está ocurriendo, pero no dónde ni por qué. Un proceso pasajero puede moverla."
    )
  };

  /* ==========================================================================
     SUBGRUPO PROVISIONAL "TIROIDES Y MICRONUTRIENTES" — Fase 2 (ENS 2016-2017)
     --------------------------------------------------------------------------
     Cinco marcadores con referencia ENS 2016-2017 y sin equivalente NHANES.
     Quedan FUERA del esquema de 31 del comparador CHRONA y FUERA de los
     puntajes de los 6 sistemas.

     Unidades: fichas técnicas de laboratorio ENS 2016-2017 ("Pdf 25 hidroxi",
     "Pdf TSH", "Pdf TF4", "Pdf Anti TPO", "Pdf folato serico").
     Notas de disponibilidad: manual de uso ENS 2016-2017, p. 5.

     El texto clínico NO está redactado: cada ficha dice "Pendiente de
     redacción clínica" y lleva needs_clinical_review: true.
     ========================================================================== */

  const CLINICAL_TEXT_PENDING = "Pendiente de redacción clínica";

  const PANEL_GROUPS = {
    thyroid_micronutrients: {
      id: "thyroid_micronutrients",
      label: "Tiroides y micronutrientes",
      provisional: true,
      inSystemScores: false,
      referenceSource: "ENS 2016-2017",
      note: "Subgrupo provisional. No entra en los puntajes de los 6 sistemas ni en el comparador CHRONA.",
      biomarkerKeys: ["vitamin_d_25oh", "tsh", "free_t4", "anti_tpo", "folate_serum"],
      needs_clinical_review: true
    }
  };

  function supplementaryBiomarker(label, unit, unitSource, referenceAvailability) {
    return {
      label: label,
      unit: unit,
      unitSource: unitSource,
      panelGroup: "thyroid_micronutrients",
      primarySystem: null,
      systems: [],
      inSystemScores: false,
      description: CLINICAL_TEXT_PENDING,
      markedSexDifference: false,
      sexDifference: null,
      referenceSource: "ENS 2016-2017",
      nhanesEquivalent: false,
      referenceAvailability: referenceAvailability || { female: true, male: true, note: null },
      needs_clinical_review: true
    };
  }

  const SUPPLEMENTARY_BIOMARKERS = {
    vitamin_d_25oh: supplementaryBiomarker(
      "25-OH vitamina D", "ng/mL", "Ficha técnica ENS 2016-2017 'Pdf 25 hidroxi'",
      {
        female: true,
        male: true,
        note: "La ENS 2016-2017 la midió solo en adultos de 65 años o más y en mujeres de 15 a 49 años."
      }
    ),
    tsh: supplementaryBiomarker("TSH", "uUI/mL", "Ficha técnica ENS 2016-2017 'Pdf TSH'"),
    free_t4: supplementaryBiomarker("T4 libre", "ng/dL", "Ficha técnica ENS 2016-2017 'Pdf TF4'"),
    anti_tpo: supplementaryBiomarker("Anti-TPO", "UI/mL", "Ficha técnica ENS 2016-2017 'Pdf Anti TPO'"),
    folate_serum: supplementaryBiomarker(
      "Folato sérico", "ng/mL", "Ficha técnica ENS 2016-2017 'Pdf folato serico'",
      {
        female: true,
        male: false,
        note: "La ENS 2016-2017 lo midió solo en mujeres de 15 a 49 años de la Región Metropolitana."
      }
    )
  };
  const SUPPLEMENTARY_BIOMARKER_KEYS = Object.keys(SUPPLEMENTARY_BIOMARKERS);

  function pendingEducation() {
    return {
      whatIs: CLINICAL_TEXT_PENDING,
      whyMatters: CLINICAL_TEXT_PENDING,
      connects: CLINICAL_TEXT_PENDING,
      related: [],
      notMeaning: null,
      notMeaningBase: EDUCATION_NOT_MEANING_BASE,
      clinicalTextPending: true,
      needs_clinical_review: true
    };
  }

  SUPPLEMENTARY_BIOMARKER_KEYS.forEach(function (key) {
    BIOMARKER_EDUCATION[key] = pendingEducation();
  });

  /* ==========================================================================
     EXPLICACIÓN DEL PUNTAJE POR SISTEMA — Demo 5.2, Paso 5
     --------------------------------------------------------------------------
     El puntaje NO se inventa aquí: lo calcula el backend y viene rotulado en la
     propia respuesta como
       score_metric: "mean_absolute_percentile_distance_from_p50"
       score_unit:   "percentile_points"
     es decir, el promedio de |percentil − 50| de los biomarcadores del sistema
     que tienen referencia disponible. El backend además ya marca su agregación
     con needs_clinical_review: true y aclara que "no estima riesgo ni severidad
     clínica".

     Lo que se agrega abajo es la REDACCIÓN en lenguaje llano de qué significa
     ese número. Es texto nuevo y sin validar: needs_clinical_review: true.
     ========================================================================== */

  const SYSTEM_SCORE_META = {
    unitLabel: "puntos percentiles",
    whatIs:
      "Es el promedio de cuánto se alejan del percentil 50 los biomarcadores de " +
      "este sistema que tienen una referencia disponible para tu edad y sexo.",
    high:
      "Un número más alto significa que, en promedio, los valores de este sistema " +
      "quedan lejos de la mitad de la población de referencia — hacia arriba o " +
      "hacia abajo, el puntaje no distingue la dirección.",
    low:
      "Un número más bajo significa que los valores se agrupan cerca de la mediana " +
      "poblacional. Cerca de la mediana no equivale a \"mejor\": solo quiere decir " +
      "que se parecen a los de la mayoría de tu grupo de referencia.",
    notMeaning:
      "No es un puntaje de riesgo, ni de severidad, ni una nota de salud. No " +
      "pondera unos biomarcadores más que otros, no establece causas y no indica " +
      "ninguna conducta. Dos sistemas con el mismo número pueden ser muy distintos.",
    needs_clinical_review: true
  };

  const SYSTEM_SCORE_EXPLANATION = {
    metabolic: {
      focus: "Resume qué tan lejos de la mediana quedan los marcadores ligados al manejo de glucosa y energía.",
      needs_clinical_review: true
    },
    immune_inflammatory: {
      focus: "Resume la posición de las células de defensa y del marcador general de inflamación.",
      needs_clinical_review: true
    },
    hematological: {
      focus: "Resume la posición de los componentes celulares de la sangre y sus medidas de tamaño y variación.",
      needs_clinical_review: true
    },
    renal: {
      focus: "Resume la posición de los marcadores de filtración, productos nitrogenados, minerales y electrolitos.",
      needs_clinical_review: true
    },
    hepatic: {
      focus: "Resume la posición de las proteínas, enzimas y pigmentos que describen el contexto hepático.",
      needs_clinical_review: true
    },
    cardiometabolic: {
      focus: "Resume la posición conjunta de glucosa, inflamación y perfil lipídico.",
      needs_clinical_review: true
    }
  };

  /* ==========================================================================
     MAPEO SISTEMA -> ESPECIALIDAD SUGERIDA — Demo 5.2, Paso 8
     --------------------------------------------------------------------------
     Tabla de "a quién preguntar", NO de diagnóstico. Es contenido nuevo y sin
     validar: needs_clinical_review: true en cada entrada.

     Criterios de redacción:
       - Se nombran especialidades, nunca condiciones ni enfermedades.
       - 2 o 3 opciones por sistema, deliberadamente conservadoras, empezando
         siempre por la puerta de entrada más general.
       - Cero lenguaje de diagnóstico ("tienes", "padeces") y cero indicación
         de tratamiento.
     ========================================================================== */

  const SPECIALTY_DISCLAIMER =
    "Esto no reemplaza la evaluación de tu médico de cabecera; es una guía de a " +
    "quién preguntar.";

  const SYSTEM_SPECIALTY_MAP = {
    metabolic: {
      specialties: ["Medicina interna o medicina familiar", "Endocrinología", "Nutrición clínica"],
      needs_clinical_review: true
    },
    immune_inflammatory: {
      specialties: ["Medicina interna o medicina familiar", "Inmunología o reumatología"],
      needs_clinical_review: true
    },
    hematological: {
      specialties: ["Medicina interna o medicina familiar", "Hematología"],
      needs_clinical_review: true
    },
    renal: {
      specialties: ["Medicina interna o medicina familiar", "Nefrología"],
      needs_clinical_review: true
    },
    hepatic: {
      specialties: ["Medicina interna o medicina familiar", "Gastroenterología o hepatología"],
      needs_clinical_review: true
    },
    cardiometabolic: {
      specialties: ["Medicina interna o medicina familiar", "Cardiología", "Endocrinología"],
      needs_clinical_review: true
    }
  };

  /* ==========================================================================
     QUÉ DICE LA LITERATURA — Demo 5.2, Paso 9
     --------------------------------------------------------------------------
     ESTE ES EL BLOQUE DE MAYOR RIESGO DE TODO EL PROYECTO. Léelo antes de
     tocarlo.

     Qué se verificó antes de escribirlo:
       - Se buscó en TODO el repositorio si existe algún documento de guía
         clínica (AHA, ACC, ESC, ADA, AASLD, KDIGO). NO EXISTE NINGUNO.
       - Lo único verificable son tres atribuciones que ya están escritas en
         backend/reference_ranges.json, en el campo optimal_target.label:
             hba1c         -> "Categoría ADA bajo umbral de prediabetes"
             triglycerides -> "Bajo umbral ACC de hipertrigliceridemia en ayunas"
             glucose       -> "Intervalo categórico de glucosa plasmática en ayunas"
         Esas tres son las únicas con `evidence_tier: "established"`.
       - El mismo archivo documenta que LDL, HDL y PCR son `contested` y por qué.

     Reglas aplicadas en consecuencia:
       - CERO cifras, umbrales, porcentajes de riesgo, años de publicación,
         URLs y citas textuales.
       - Cada entrada declara si su atribución es verificable en este
         repositorio (`verifiableInRepo`) o si solo se nombra la sociedad de
         forma orientativa. La interfaz lo muestra.
       - Cuando el repositorio documenta un límite (los `contested`), se
         reproduce ese límite en vez de inventar una recomendación.
       - Redacción en condicional y en plural genérico ("suelen priorizar"),
         nunca "la guía X dice que...".

     TODO el bloque está marcado needs_clinical_review: true.
     ========================================================================== */

  const LITERATURE_DISCLAIMER =
    "Esto no es un diagnóstico. Es información preventiva y educativa. No " +
    "reemplaza a tu médico — al contrario, te da mejores preguntas para tu " +
    "próxima consulta.";

  const LITERATURE_SCOPE_NOTE =
    "Esta plataforma no contiene los documentos de las guías clínicas. Lo que " +
    "sigue describe, en términos generales, qué tipo de marcadores suelen " +
    "priorizar las sociedades de cada área y por qué son relevantes. No " +
    "reproduce sus contenidos ni sus umbrales.";

  const SYSTEM_LITERATURE = {
    metabolic: {
      bodies: "Sociedades de diabetes y endocrinología, como la ADA",
      verifiableInRepo: true,
      verifiedNote:
        "La categoría ADA para HbA1c es la única atribución de este sistema que " +
        "está registrada en las referencias de esta plataforma.",
      summary:
        "Las guías del área metabólica suelen mirar en conjunto la glucosa en " +
        "ayunas y la HbA1c, porque una describe un momento puntual y la otra un " +
        "promedio de varias semanas. También suelen insistir en que un solo " +
        "valor aislado rara vez alcanza para caracterizar una situación, y en " +
        "que el contexto de la persona pesa tanto como el número.",
      needs_clinical_review: true
    },
    cardiometabolic: {
      bodies: "Sociedades de cardiología, como la ACC, la AHA o la ESC",
      verifiableInRepo: true,
      verifiedNote:
        "El umbral ACC para triglicéridos en ayunas es la única atribución de " +
        "este sistema registrada en las referencias de esta plataforma.",
      summary:
        "Las guías de cardiología suelen priorizar el seguimiento del perfil " +
        "lipídico completo junto con la presión arterial en la prevención " +
        "cardiovascular, y no una fracción del perfil por separado. Es habitual " +
        "que subrayen que las metas dependen del riesgo global de cada persona y " +
        "de sus antecedentes, no de un valor universal. Las referencias de esta " +
        "plataforma dejan constancia de eso mismo: registran que las metas de LDL " +
        "dependen del riesgo y los antecedentes, y que no existe un objetivo " +
        "único aplicable a todo el mundo.",
      needs_clinical_review: true
    },
    hepatic: {
      bodies: "Sociedades de hepatología y gastroenterología, como la AASLD",
      verifiableInRepo: false,
      summary:
        "Las guías del área hepática suelen leer las enzimas hepáticas en " +
        "conjunto y no de a una, porque la relación entre ellas aporta más " +
        "contexto que cada valor por separado. Suelen recordar además que " +
        "algunas de esas enzimas también provienen de otros tejidos, de modo " +
        "que un valor por sí solo no localiza el origen.",
      needs_clinical_review: true
    },
    renal: {
      bodies: "Sociedades de nefrología, como KDIGO",
      verifiableInRepo: false,
      summary:
        "Las guías del área renal suelen apoyarse en marcadores de filtración " +
        "junto con el contexto clínico de la persona, más que en un valor " +
        "aislado de sangre. Es habitual que señalen que estos marcadores dependen " +
        "de factores como la masa muscular y la hidratación, y que suelen " +
        "interpretarse en el tiempo antes que en una sola medición.",
      needs_clinical_review: true
    },
    immune_inflammatory: {
      bodies: "Sociedades de medicina interna, inmunología y reumatología",
      verifiableInRepo: false,
      summary:
        "En el área inflamatoria e inmune, la lectura habitual es que los " +
        "marcadores generales indican que hay actividad, pero no dónde ni por " +
        "qué. Suelen interpretarse junto al cuadro clínico y repetirse en el " +
        "tiempo, porque procesos pasajeros pueden moverlos. Las referencias de " +
        "esta plataforma registran además una limitación propia: su campo de PCR " +
        "combina PCR convencional y de alta sensibilidad, así que las categorías " +
        "cardiovasculares de hs-PCR no se le pueden aplicar.",
      needs_clinical_review: true
    },
    hematological: {
      bodies: "Sociedades de hematología y medicina interna",
      verifiableInRepo: false,
      summary:
        "En el área hematológica es habitual que los componentes del hemograma " +
        "se lean como un conjunto: recuento, concentración, tamaño promedio y " +
        "variación de tamaño describen el mismo grupo de células desde ángulos " +
        "distintos. También suele subrayarse que las distribuciones difieren de " +
        "forma marcada entre hombres y mujeres, algo que esta plataforma aplica " +
        "en todas sus comparaciones.",
      needs_clinical_review: true
    }
  };

  const API = {
    version: "5.0.0",
    coreBiomarkerCount: CORE_BIOMARKER_COUNT,
    biomarkerKeys: BIOMARKER_KEYS,
    biomarkers: BIOMARKERS,
    supplementaryBiomarkerKeys: SUPPLEMENTARY_BIOMARKER_KEYS,
    supplementaryBiomarkers: SUPPLEMENTARY_BIOMARKERS,
    panelGroups: PANEL_GROUPS,
    clinicalTextPending: CLINICAL_TEXT_PENDING,
    biomarkerEducation: BIOMARKER_EDUCATION,
    educationDisclaimer: EDUCATION_NOT_MEANING_BASE,
    systemScoreMeta: SYSTEM_SCORE_META,
    systemScoreExplanation: SYSTEM_SCORE_EXPLANATION,
    systemSpecialtyMap: SYSTEM_SPECIALTY_MAP,
    specialtyDisclaimer: SPECIALTY_DISCLAIMER,
    systemLiterature: SYSTEM_LITERATURE,
    literatureDisclaimer: LITERATURE_DISCLAIMER,
    literatureScopeNote: LITERATURE_SCOPE_NOTE,
    systems: SYSTEMS,
    contextualExtras: CONTEXTUAL_EXTRAS,
    physiologicalContexts: PHYSIOLOGICAL_CONTEXTS,
    trajectoryNotice: TRAJECTORY_NOTICE,
    trajectoryScenarios: TRAJECTORY_SCENARIOS,
    consultationQuestions: CONSULTATION_QUESTIONS,
    sources: SOURCES,
    importTemplates: IMPORT_TEMPLATES,
    helpers: {
      getBiomarker: getBiomarker,
      listBiomarkers: listBiomarkers,
      biomarkersForSystem: biomarkersForSystem,
      normalizeContextFlags: normalizeContextFlags,
      contextAnnotations: contextAnnotations,
      buildCsvTemplate: buildCsvTemplate,
      buildJsonTemplate: buildJsonTemplate,
      buildJsonTemplateObject: buildJsonTemplateObject
    }
  };

  return deepFreeze(API);
}));
