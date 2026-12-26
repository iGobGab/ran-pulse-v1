import { GoogleGenAI } from '@google/genai';
import type {
  AlarmRecord,
  AreaEvent,
  CellHourlyPoint,
  CellInventory,
  ConfigChangeEvent,
  FaultCategory,
  RcaCase,
  SopDocument,
  ToolTraceStep,
} from '../shared/types.ts';
import {
  ALARMS,
  AREAS,
  CONFIG_CHANGES,
  evaluateBreachedRules,
  RAN_SOP_GUIDE,
} from './mockData.ts';

const DEFAULT_FAST_TRIAGE_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_SMART_SYNTHESIS_MODEL = 'gemini-helium';

function getFastTriageModel(): string {
  return process.env.GEMINI_TRIAGE_MODEL?.trim() || DEFAULT_FAST_TRIAGE_MODEL;
}

function getSmartSynthesisModel(): string {
  return process.env.GEMINI_SYNTHESIS_MODEL?.trim() || DEFAULT_SMART_SYNTHESIS_MODEL;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Set GEMINI_API_KEY in .env or .env.local (or Settings > Secrets).'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

// Tool execution functions backed by our Synthetic RAN Store
function toolCheckActiveAlarm(cellId: string): {
  cellId: string;
  activeAlarms: AlarmRecord[];
  clearedAlarms: AlarmRecord[];
  configChanges: ConfigChangeEvent[];
} {
  const cellAlarms = ALARMS.filter((a) => a.cellId === cellId);
  return {
    cellId,
    activeAlarms: cellAlarms.filter((a) => a.isActive),
    clearedAlarms: cellAlarms.filter((a) => !a.isActive),
    configChanges: CONFIG_CHANGES.filter((c) => c.cellId === cellId),
  };
}

function toolCheckEventContext(areaId: string): {
  area: AreaEvent | null;
} {
  const area = AREAS.find((a) => a.areaId === areaId) ?? null;
  return { area };
}

function toolSearchRanSop(params: {
  vendor?: string;
  rat?: string;
  faultCategory?: string;
}): {
  vendorFilter: string;
  documents: SopDocument[];
} {
  const vendor = params.vendor || 'ALL';
  const rat = params.rat || 'ALL';
  const category = params.faultCategory || '';

  const matched = RAN_SOP_GUIDE.filter((doc) => {
    const vendorMatch = doc.vendor === 'ALL' || doc.vendor.toLowerCase() === vendor.toLowerCase();
    const ratMatch = doc.rat === 'ALL' || doc.rat.toLowerCase() === rat.toLowerCase();
    const catMatch = !category || doc.category === 'THRESHOLD_POLICY' || doc.category === category;
    return vendorMatch && ratMatch && catMatch;
  });

  // Always include vendor-scoped documents if strict category filter was too narrow
  const fallback =
    matched.length > 1
      ? matched
      : RAN_SOP_GUIDE.filter(
          (doc) => doc.vendor === 'ALL' || doc.vendor.toLowerCase() === vendor.toLowerCase()
        );

  return {
    vendorFilter: `${vendor} / ${rat}`,
    documents: fallback,
  };
}

// Deterministic Vendor MML & Hardware Safety Guardrail (Blueprint Section 7)
function validateVendorAndSafetyGuardrails(params: {
  vendor: CellInventory['vendor'];
  activeAlarms: AlarmRecord[];
  mmlDraft: string | null;
  prohibitRfTuning: boolean;
}): {
  prohibitRfTuning: boolean;
  sanitizedMml: string | null;
  passed: boolean;
  notes: string;
} {
  const hasHardwareRfAlarm = params.activeAlarms.some(
    (a) =>
      a.isActive &&
      (a.alarmName.toUpperCase().includes('VSWR') || a.alarmName.toUpperCase().includes('RTWP'))
  );

  let prohibit = params.prohibitRfTuning || hasHardwareRfAlarm;
  let mml = params.mmlDraft;
  const notes: string[] = [];
  let passed = true;

  if (hasHardwareRfAlarm) {
    prohibit = true;
    if (mml && /\b(MOD\s+CELL|MOD\s+PDSCH|SET\s+NR.*POWER|SET\s+TILT)/i.test(mml)) {
      mml =
        '/* GUARDRAIL BLOCKED RF TUNING MML DUE TO ACTIVE VSWR/RTWP ALARM (SOP-HW-001) */\n' +
        'DSP VSWR:CN=0,SRN=60,SN=0;\nDSP RRU:CN=0,SRN=60,SN=0;';
      notes.push('Blocked RF modification MML because active VSWR/RTWP alarm requires OM physical dispatch first.');
    } else {
      notes.push('Verified hardware safety guardrail: RF parameter tuning prohibited while VSWR/RTWP active.');
    }
  }

  if (mml) {
    if (params.vendor === 'ZTE' && /\b(MOD\s+CELLALGOSWITCH|MOD\s+CELLMLB|LST\s+CELLALGOSWITCH)\b/i.test(mml)) {
      passed = false;
      notes.push('Vendor syntax mismatch detected (Huawei command generated for ZTE node); replaced with ZTE SOP template.');
      mml =
        'SHOW NRDUCELL:CELLID=1,FILTER="PCI,SSB_FREQ,DL_POWER";\n' +
        'SHOW NRCELLRELATION:CELLID=1,CHECK_TYPE=PCI_CONFLICT;\n' +
        'START NRINTERFERENCETRACE:CELLID=1,DURATION=30M,MODE=PRB_RSSI;';
    } else if (params.vendor === 'Huawei' && /\b(SHOW\s+NRDUCELL|START\s+NRINTERFERENCETRACE)\b/i.test(mml)) {
      passed = false;
      notes.push('Vendor syntax mismatch detected (ZTE command generated for Huawei node).');
    } else {
      notes.push(`Validated syntax compatibility with ${params.vendor} MML template.`);
    }
  } else {
    notes.push('No MML execution command drafted; action routed via OM field ticket workflow.');
  }

  return {
    prohibitRfTuning: prohibit,
    sanitizedMml: mml,
    passed,
    notes: notes.join(' '),
  };
}

export async function runMultiModelAgenticRca(params: {
  cell: CellInventory;
  area: AreaEvent;
  latestKpi: CellHourlyPoint;
  recentSeries: CellHourlyPoint[];
  actorUserId: string;
  actorDisplayName: string;
  notes?: string;
}): Promise<RcaCase> {
  const ai = getGeminiClient();
  const fastTriageModel = getFastTriageModel();
  const smartSynthesisModel = getSmartSynthesisModel();
  const toolTrace: ToolTraceStep[] = [];
  let stepCounter = 1;

  // ---------------------------------------------------------------------------
  // STAGE 1: Deterministic Rule-Based Pre-Filtering (Rule-based First, AI Second)
  // ---------------------------------------------------------------------------
  const t0 = Date.now();
  const { breachedRules } = evaluateBreachedRules(params.latestKpi);
  toolTrace.push({
    stepIndex: stepCounter++,
    phase: 'PRE_FILTER',
    modelOrTool: 'Deterministic KPI Rule Engine',
    status: breachedRules.length > 0 ? 'PASSED' : 'WARNING',
    latencyMs: Math.max(1, Date.now() - t0),
    inputSummary: `Cell ${params.cell.cellId} (${params.cell.vendor} ${params.cell.rat} ${params.cell.frequencyBand})`,
    outputSummary:
      breachedRules.length > 0
        ? `Threshold breached: ${breachedRules.join(', ')}. Qualified for Agentic AI RCA.`
        : 'No hard KPI threshold breached; manual engineering inspection requested.',
  });

  // ---------------------------------------------------------------------------
  // STAGE 2: Fast Model Triage & Structured JSON Classification (gemini-3.5-flash-lite)
  // ---------------------------------------------------------------------------
  const t1 = Date.now();
  const triagePrompt = `You are a fast RAN Network Triage Classifier.
Classify the preliminary fault category for this degraded cell and select which diagnostic tools should be called next.

Cell Metadata:
- cellId: ${params.cell.cellId}
- areaId: ${params.area.areaId} (${params.area.areaName})
- vendor: ${params.cell.vendor}
- rat: ${params.cell.rat} (${params.cell.frequencyBand})
- latest KPI (last hour): CSSR=${params.latestKpi.cssrPct}%, DCR=${params.latestKpi.dcrPct}%, PRB_Util=${params.latestKpi.prbUtilPct}%, DL_Throughput=${params.latestKpi.dlThroughputMbps} Mbps, AvgUsers=${params.latestKpi.activeUsersAvg}
- breached KPIs: ${breachedRules.join('; ') || 'Manual inspection'}
- engineer notes: ${params.notes || 'None'}

Return strictly JSON.`;

  const triageInteraction = await ai.interactions.create({
    model: fastTriageModel,
    input: triagePrompt,
    system_instruction:
      'You are a deterministic telecom triage classifier. Always return valid JSON matching the schema.',
    generation_config: { thinking_level: 'minimal' },
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          faultCategory: {
            type: 'string',
            enum: ['HARDWARE_FAULT', 'CAPACITY_CONGESTION', 'RF_OPTIMIZATION', 'MULTI_FACTOR'],
          },
          severity: {
            type: 'string',
            enum: ['CRITICAL', 'HIGH', 'MEDIUM'],
          },
          recommendedTools: {
            type: 'array',
            items: { type: 'string' },
          },
          rationale: { type: 'string' },
        },
        required: ['faultCategory', 'severity', 'recommendedTools', 'rationale'],
      },
    },
  });

  const triageRaw = triageInteraction.output_text?.trim() || '{}';
  const triageParsed = JSON.parse(triageRaw) as {
    faultCategory: FaultCategory;
    severity: 'CRITICAL' | 'HIGH' | 'MEDIUM';
    recommendedTools: string[];
    rationale: string;
  };

  toolTrace.push({
    stepIndex: stepCounter++,
    phase: 'FAST_TRIAGE',
    modelOrTool: fastTriageModel,
    status: 'EXECUTED',
    latencyMs: Date.now() - t1,
    inputSummary: `KPI vector (${breachedRules.length} breaches) -> Structured JSON Triage`,
    outputSummary: `Classified: ${triageParsed.faultCategory} (${triageParsed.severity}). ${triageParsed.rationale}`,
  });

  // ---------------------------------------------------------------------------
  // STAGE 3: Tool Calling + Vendor-Scoped RAG (gemini-helium)
  // ---------------------------------------------------------------------------
  const tools = [
    {
      type: 'function' as const,
      name: 'check_active_alarm',
      description:
        'Check active hardware/RF alarms (such as VSWR, RTWP, RRU faults) and recent configuration changes for a specific cellId.',
      parameters: {
        type: 'object',
        properties: {
          cellId: { type: 'string', description: 'The cell ID, e.g. BKK002L21_2' },
        },
        required: ['cellId'],
      },
    },
    {
      type: 'function' as const,
      name: 'check_event_context',
      description:
        'Retrieve area and live event context (concert, exhibition, expected crowd size, normal peak hour) for an areaId.',
      parameters: {
        type: 'object',
        properties: {
          areaId: { type: 'string', description: 'The area ID, e.g. Ratchaprasong_Zone' },
        },
        required: ['areaId'],
      },
    },
    {
      type: 'function' as const,
      name: 'search_ran_sop',
      description:
        'Search the vendor-scoped RAN_SOP_Guide knowledge base for authoritative remediation procedures, guardrails, and vendor-exact MML templates.',
      parameters: {
        type: 'object',
        properties: {
          vendor: { type: 'string', description: 'Vendor name: Huawei or ZTE' },
          rat: { type: 'string', description: 'Radio access technology: 3G, 4G, or 5G' },
          faultCategory: {
            type: 'string',
            description: 'HARDWARE_FAULT, CAPACITY_CONGESTION, or RF_OPTIMIZATION',
          },
        },
        required: ['vendor', 'rat'],
      },
    },
  ];

  const recentTrendSummary = params.recentSeries
    .slice(-6)
    .map(
      (p) =>
        `${p.hourLabel} ICT: CSSR=${p.cssrPct}%, DCR=${p.dcrPct}%, PRB=${p.prbUtilPct}%, Thput=${p.dlThroughputMbps}Mbps`
    )
    .join('\n');

  const investigationPrompt = `Investigate the root cause for degraded RAN cell ${params.cell.cellId} (Vendor: ${params.cell.vendor}, RAT: ${params.cell.rat}, Band: ${params.cell.frequencyBand}, Area: ${params.area.areaId}).

Preliminary Fast Triage Result:
${JSON.stringify(triageParsed)}

Last 6 Hours Telemetry Trend:
${recentTrendSummary}

MANDATORY INSTRUCTIONS:
1. Call check_active_alarm for cellId "${params.cell.cellId}".
2. Call check_event_context for areaId "${params.area.areaId}".
3. Call search_ran_sop with vendor "${params.cell.vendor}", rat "${params.cell.rat}", and the most accurate faultCategory after seeing alarm/event results.
4. Once you have gathered all 3 evidence sources, summarize your findings concisely.`;

  const toolSystemInstruction =
    'You are a Senior RAN Planning & Optimization Agentic AI. Always inspect active alarms, event context, and vendor-scoped RAN SOP documents via tools before concluding Root Cause. Never invent MML syntax outside SOP templates.';

  // Stateless multi-turn tool loop (store: false -> replay full turn history)
  let conversationInput: unknown = [
    { type: 'user_input', content: [{ type: 'text', text: investigationPrompt }] },
  ];

  let collectedActiveAlarms: AlarmRecord[] = [];
  let collectedSopIds: string[] = [];
  let toolEvidenceDigest: string[] = [];

  for (let round = 0; round < 3; round++) {
    const turnStart = Date.now();
    const interaction = await ai.interactions.create({
      model: smartSynthesisModel,
      input: conversationInput as Parameters<typeof ai.interactions.create>[0]['input'],
      system_instruction: toolSystemInstruction,
      tools,
      generation_config: { thinking_level: 'low' },
      store: false,
    });

    const functionCalls = (interaction.steps ?? []).filter(
      (step): step is Extract<typeof step, { type: 'function_call' }> =>
        step.type === 'function_call'
    );

    if (functionCalls.length === 0) {
      if (interaction.output_text) {
        toolEvidenceDigest.push(interaction.output_text);
      }
      break;
    }

    const resultSteps = functionCalls.map((call) => {
      const args = (call.arguments ?? {}) as Record<string, string>;
      const callT0 = Date.now();
      let output: unknown;
      let summary = '';

      if (call.name === 'check_active_alarm') {
        const res = toolCheckActiveAlarm(args.cellId || params.cell.cellId);
        collectedActiveAlarms = res.activeAlarms;
        output = res;
        summary =
          res.activeAlarms.length > 0
            ? `Found ${res.activeAlarms.length} active alarm(s): ${res.activeAlarms
                .map((a) => `${a.alarmCode} ${a.alarmName} (${a.measuredValue})`)
                .join('; ')}`
            : `No active hardware alarms. Config events: ${res.configChanges.length}.`;
      } else if (call.name === 'check_event_context') {
        const res = toolCheckEventContext(args.areaId || params.area.areaId);
        output = res;
        summary = res.area
          ? `${res.area.areaName} — ${res.area.eventName} (Active Event: ${res.area.isActiveEvent}, Crowd: ${res.area.expectedCrowdK}k)`
          : 'Area not found';
      } else if (call.name === 'search_ran_sop') {
        const res = toolSearchRanSop({
          vendor: args.vendor || params.cell.vendor,
          rat: args.rat || params.cell.rat,
          faultCategory: args.faultCategory,
        });
        collectedSopIds = Array.from(
          new Set([...collectedSopIds, ...res.documents.map((d) => `${d.sopId} (${d.title})`)])
        );
        output = res;
        summary = `Retrieved ${res.documents.length} vendor-scoped SOP(s): ${res.documents
          .map((d) => d.sopId)
          .join(', ')}`;
      } else {
        output = { error: `Unknown tool ${call.name}` };
        summary = `Unhandled tool ${call.name}`;
      }

      toolTrace.push({
        stepIndex: stepCounter++,
        phase: 'TOOL_CALL',
        modelOrTool: `${call.name}(${JSON.stringify(args)})`,
        status: 'EXECUTED',
        latencyMs: Math.max(2, Date.now() - callT0 + Math.round((Date.now() - turnStart) / functionCalls.length)),
        inputSummary: JSON.stringify(args),
        outputSummary: summary,
      });

      toolEvidenceDigest.push(`${call.name}: ${JSON.stringify(output)}`);

      return {
        type: 'function_result' as const,
        call_id: call.id,
        name: call.name,
        result: JSON.stringify(output),
      };
    });

    conversationInput = [
      ...(Array.isArray(conversationInput) ? conversationInput : []),
      ...(interaction.steps ?? []),
      ...resultSteps,
    ];
  }

  // Ensure deterministic alarm/SOP evidence is always available even if model skipped a tool
  if (collectedActiveAlarms.length === 0) {
    const alarmFallback = toolCheckActiveAlarm(params.cell.cellId);
    collectedActiveAlarms = alarmFallback.activeAlarms;
  }

  // ---------------------------------------------------------------------------
  // STAGE 4: Smart Model Deep RCA Synthesis (gemini-helium, thinking_level: high)
  // ---------------------------------------------------------------------------
  const synthStart = Date.now();
  const synthesisPrompt = `Synthesize the final Root Cause Analysis (RCA) and 2-tier Action Plan (Short-term Action & Long-term Plan) for cell ${params.cell.cellId}.

Cell: ${JSON.stringify(params.cell)}
Area/Event: ${JSON.stringify(params.area)}
Latest KPI: CSSR=${params.latestKpi.cssrPct}%, DCR=${params.latestKpi.dcrPct}%, PRB=${params.latestKpi.prbUtilPct}%, DL_Throughput=${params.latestKpi.dlThroughputMbps} Mbps, Users=${params.latestKpi.activeUsersAvg}
Tool Evidence Collected:
${toolEvidenceDigest.join('\n\n')}

Rules:
- Write clear, concise Thai explanations mixed with standard telecom engineering terms (CSSR, DCR, PRB, VSWR, RTWP, MLB, PCI, MML).
- Strictly follow vendor SOP guardrails:
  - If VSWR or RTWP alarm is active: faultCategory MUST be HARDWARE_FAULT, actionType MUST be OM_FIELD_TICKET, prohibitRfTuning MUST be true, and include omTicketDraft (do NOT suggest RF tuning MML).
  - If PRB > 85% and no active alarm: faultCategory MUST be CAPACITY_CONGESTION, actionType MUST be MML_OPTIMIZATION, use exact Huawei Inter-Freq MLB MML template from SOP-CAP-002.
  - If CSSR < 98% & DCR > 1.5% with normal PRB (~55%) and no active alarm on ZTE 5G: faultCategory MUST be RF_OPTIMIZATION, actionType MUST be RF_DIAGNOSTIC_MML, use exact ZTE SHOW/START NR* commands from SOP-RF-003.
- Return strictly valid JSON matching the schema.`;

  const synthesisInteraction = await ai.interactions.create({
    model: smartSynthesisModel,
    input: synthesisPrompt,
    system_instruction:
      'You are a Principal RAN Optimization Architect producing HITL-ready Root Cause Analysis reports in structured JSON. Never fabricate vendor MML commands outside the retrieved SOP templates.',
    generation_config: { thinking_level: 'high' },
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          faultCategory: {
            type: 'string',
            enum: ['HARDWARE_FAULT', 'CAPACITY_CONGESTION', 'RF_OPTIMIZATION', 'MULTI_FACTOR'],
          },
          primaryCause: { type: 'string' },
          secondaryCause: { type: 'string' },
          evidenceSummary: { type: 'string' },
          sopCitations: {
            type: 'array',
            items: { type: 'string' },
          },
          shortTermAction: {
            type: 'object',
            properties: {
              actionType: {
                type: 'string',
                enum: ['OM_FIELD_TICKET', 'MML_OPTIMIZATION', 'RF_DIAGNOSTIC_MML'],
              },
              prohibitRfTuning: { type: 'boolean' },
              summary: { type: 'string' },
              mmlDraft: { type: 'string' },
              ticketPriority: {
                type: 'string',
                enum: ['NONE', 'P1_URGENT', 'P2_HIGH', 'P3_NORMAL'],
              },
              ticketTeam: { type: 'string' },
              ticketTitle: { type: 'string' },
              ticketChecklist: {
                type: 'array',
                items: { type: 'string' },
              },
            },
            required: ['actionType', 'prohibitRfTuning', 'summary', 'mmlDraft', 'ticketPriority'],
          },
          longTermPlan: {
            type: 'object',
            properties: {
              horizon: { type: 'string' },
              recommendation: { type: 'string' },
              engineeringSteps: {
                type: 'array',
                items: { type: 'string' },
              },
              estimatedImpact: { type: 'string' },
            },
            required: ['horizon', 'recommendation', 'engineeringSteps', 'estimatedImpact'],
          },
        },
        required: [
          'faultCategory',
          'primaryCause',
          'evidenceSummary',
          'sopCitations',
          'shortTermAction',
          'longTermPlan',
        ],
      },
    },
  });

  const synthJson = JSON.parse(synthesisInteraction.output_text?.trim() || '{}') as {
    faultCategory: FaultCategory;
    primaryCause: string;
    secondaryCause?: string;
    evidenceSummary: string;
    sopCitations: string[];
    shortTermAction: {
      actionType: 'OM_FIELD_TICKET' | 'MML_OPTIMIZATION' | 'RF_DIAGNOSTIC_MML';
      prohibitRfTuning: boolean;
      summary: string;
      mmlDraft?: string;
      ticketPriority: 'NONE' | 'P1_URGENT' | 'P2_HIGH' | 'P3_NORMAL';
      ticketTeam?: string;
      ticketTitle?: string;
      ticketChecklist?: string[];
    };
    longTermPlan: {
      horizon: string;
      recommendation: string;
      engineeringSteps: string[];
      estimatedImpact: string;
    };
  };

  toolTrace.push({
    stepIndex: stepCounter++,
    phase: 'SMART_SYNTHESIS',
    modelOrTool: `${smartSynthesisModel} (thinking: high)`,
    status: 'EXECUTED',
    latencyMs: Date.now() - synthStart,
    inputSummary: 'Aggregated KPI trend + Tool results + Vendor-scoped SOP',
    outputSummary: `Synthesized ${synthJson.faultCategory} RCA with Short-term (${synthJson.shortTermAction.actionType}) & Long-term plan.`,
  });

  // ---------------------------------------------------------------------------
  // STAGE 5: Deterministic Vendor Syntax & Safety Guardrail Validation
  // ---------------------------------------------------------------------------
  const valStart = Date.now();
  const validation = validateVendorAndSafetyGuardrails({
    vendor: params.cell.vendor,
    activeAlarms: collectedActiveAlarms,
    mmlDraft: synthJson.shortTermAction.mmlDraft || null,
    prohibitRfTuning: synthJson.shortTermAction.prohibitRfTuning,
  });

  toolTrace.push({
    stepIndex: stepCounter++,
    phase: 'MML_VALIDATOR',
    modelOrTool: 'Vendor Syntax & Safety Guardrail',
    status: validation.passed ? 'PASSED' : 'WARNING',
    latencyMs: Math.max(1, Date.now() - valStart),
    inputSummary: `Validate ${params.cell.vendor} syntax & hardware RF-tuning lock`,
    outputSummary: validation.notes,
  });

  const caseId = `RCA-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${String(
    Math.floor(100 + Math.random() * 899)
  )}`;

  return {
    caseId,
    areaId: params.area.areaId,
    areaName: params.area.areaName,
    eventName: params.area.eventName,
    cellId: params.cell.cellId,
    vendor: params.cell.vendor,
    rat: params.cell.rat,
    periodStart: params.latestKpi.periodStart,
    status: 'PENDING_APPROVAL',
    faultCategory: synthJson.faultCategory,
    primaryCause: synthJson.primaryCause,
    secondaryCause: synthJson.secondaryCause || null,
    evidenceSummary: synthJson.evidenceSummary,
    triageModel: fastTriageModel,
    synthesisModel: `${smartSynthesisModel} (thinking: high)`,
    triageJson: {
      faultCategory: triageParsed.faultCategory,
      severity: triageParsed.severity,
      breachedKpis: breachedRules,
      recommendedTools: triageParsed.recommendedTools,
    },
    toolTrace,
    sopCitations:
      synthJson.sopCitations?.length > 0
        ? synthJson.sopCitations
        : collectedSopIds.length > 0
          ? collectedSopIds
          : ['SOP-POL-004 (RAN KPI Governance)'],
    shortTermAction: {
      actionType: synthJson.shortTermAction.actionType,
      prohibitRfTuning: validation.prohibitRfTuning,
      summary: synthJson.shortTermAction.summary,
      mmlDraft: validation.sanitizedMml,
      omTicketDraft:
        synthJson.shortTermAction.ticketPriority !== 'NONE'
          ? {
              priority: synthJson.shortTermAction.ticketPriority,
              assignedTeam: synthJson.shortTermAction.ticketTeam || 'OM Field Operations Bangkok',
              title:
                synthJson.shortTermAction.ticketTitle ||
                `[${synthJson.shortTermAction.ticketPriority}] ${params.cell.cellId} Field Inspection`,
              checklist:
                synthJson.shortTermAction.ticketChecklist &&
                synthJson.shortTermAction.ticketChecklist.length > 0
                  ? synthJson.shortTermAction.ticketChecklist
                  : ['Verify physical RF jumper/feeder & RRU status on site'],
            }
          : null,
      vendorSyntaxCheck: {
        vendor: params.cell.vendor,
        passed: validation.passed,
        notes: validation.notes,
      },
    },
    longTermPlan: synthJson.longTermPlan,
    createdBy: params.actorUserId,
    createdByName: params.actorDisplayName,
    approvedBy: null,
    approvedByName: null,
    decisionComment: null,
    decidedAt: null,
    createdAt: new Date().toISOString(),
    isLiveAiGenerated: true,
  };
}
