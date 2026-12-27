import { useRef, useState } from 'react';
import { Bot, ExternalLink, MessageSquare, Send, Sparkles, X } from 'lucide-react';
import { ApiError, ranApi } from '../api/client';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  usedLlm?: boolean;
  references?: {
    areas: Array<{ areaId: string; areaName: string; health: string }>;
    rcaCases: Array<{ caseId: string; cellId: string; areaId: string }>;
    sites: Array<{ siteCode: string; system: string; province: string }>;
    zones: Array<{ zoneId: string; zoneName: string }>;
  };
}

interface RanAssistantChatProps {
  actorUserId: string;
  onNavigateRca: (areaId: string, cellId?: string) => void;
  onNavigateServingCells: (zoneId?: string) => void;
  onNavigateSiteLocations: () => void;
}

const QUICK_PROMPTS = [
  'สรุป KPI และพื้นที่ที่ Congested',
  'Root cause ของ BKK004N26_1',
  'ค้นหา site_code SDABA',
  'Serving cell แนวรถไฟฟ้า BTS',
];

export function RanAssistantChat({
  actorUserId,
  onNavigateRca,
  onNavigateServingCells,
  onNavigateSiteLocations,
}: RanAssistantChatProps) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'สวัสดีครับ ผมคือ **RAN Pulse AI Copilot** ถามข้อมูลได้ทั้ง **KPI / Traffic**, **Root Cause (RCA)**, **Site Location (`v_slims_pws_radio`)**, และ **Serving Cell / Polygon** ได้เลยครับ',
    },
  ]);
  const endRef = useRef<HTMLDivElement | null>(null);

  const sendMessage = async (textToSend: string) => {
    const trimmed = textToSend.trim();
    if (!trimmed || sending) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setSending(true);

    try {
      const res = await ranApi.askRanAssistant(actorUserId, trimmed);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: res.answer,
          usedLlm: res.usedLlm,
          references: res.references,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          text:
            err instanceof ApiError
              ? `เกิดข้อผิดพลาด: ${err.message}`
              : 'ไม่สามารถติดต่อ AI Assistant ได้ในขณะนี้',
        },
      ]);
    } finally {
      setSending(false);
      setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-full border border-[#B2D235]/50 bg-[#0B172C]/95 px-4 py-3 text-xs font-bold text-white shadow-2xl backdrop-blur hover:bg-[#132647] cursor-pointer"
      >
        <Sparkles className="h-4 w-4 text-[#B2D235]" />
        <span>AI RAN Copilot Chat</span>
        <MessageSquare className="h-3.5 w-3.5 text-sky-400" />
      </button>
    );
  }

  return (
    <div className="fixed bottom-5 right-5 z-50 flex h-[560px] w-[390px] max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-2xl border border-[#223C68] bg-[#0B172C] shadow-2xl">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[#182C50] bg-[#071122] px-4 py-3">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#B2D235]/15 text-[#B2D235]">
            <Bot className="h-4 w-4" />
          </div>
          <div>
            <div className="text-xs font-bold text-white">AI RAN Copilot Chat</div>
            <div className="text-[10px] text-slate-400">
              KPI · Root Cause · Site Location · Serving Cell
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Quick Prompts */}
      <div className="flex gap-1.5 overflow-x-auto border-b border-[#182C50] bg-[#09152B] px-3 py-2">
        {QUICK_PROMPTS.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => void sendMessage(q)}
            className="shrink-0 rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-[10px] text-sky-200 hover:bg-sky-500/20"
          >
            {q}
          </button>
        ))}
      </div>

      {/* Messages */}
      <div className="flex-1 space-y-3 overflow-y-auto p-3 text-xs">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
          >
            <div
              className={`max-w-[92%] whitespace-pre-wrap rounded-xl px-3 py-2 leading-relaxed ${
                m.role === 'user'
                  ? 'bg-[#B2D235] text-[#061326] font-medium'
                  : 'border border-[#1C3254] bg-[#071122] text-slate-200'
              }`}
            >
              {m.text}
            </div>

            {m.references && (
              <div className="mt-1.5 flex flex-wrap gap-1">
                {m.references.rcaCases.slice(0, 2).map((r) => (
                  <button
                    key={r.caseId}
                    type="button"
                    onClick={() => onNavigateRca(r.areaId, r.cellId)}
                    className="inline-flex items-center gap-1 rounded border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[10px] text-amber-300 hover:bg-amber-500/20"
                  >
                    <ExternalLink className="h-2.5 w-2.5" />
                    RCA: {r.cellId}
                  </button>
                ))}
                {m.references.sites.slice(0, 2).map((s) => (
                  <button
                    key={`${s.siteCode}-${s.system}`}
                    type="button"
                    onClick={onNavigateSiteLocations}
                    className="inline-flex items-center gap-1 rounded border border-lime-500/35 bg-lime-500/10 px-2 py-0.5 text-[10px] text-lime-300 hover:bg-lime-500/20"
                  >
                    <ExternalLink className="h-2.5 w-2.5" />
                    Site: {s.siteCode}
                  </button>
                ))}
                {m.references.zones.slice(0, 2).map((z) => (
                  <button
                    key={z.zoneId}
                    type="button"
                    onClick={() => onNavigateServingCells(z.zoneId)}
                    className="inline-flex items-center gap-1 rounded border border-sky-500/35 bg-sky-500/10 px-2 py-0.5 text-[10px] text-sky-300 hover:bg-sky-500/20"
                  >
                    <ExternalLink className="h-2.5 w-2.5" />
                    Zone: {z.zoneName}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
        {sending && (
          <div className="text-[11px] text-sky-300 animate-pulse">
            กำลังค้นหาข้อมูล KPI / RCA / Site / Serving Cell ...
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage(input);
        }}
        className="flex items-center gap-2 border-t border-[#182C50] bg-[#071122] p-2.5"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="ถาม KPI, Root cause, site_code, serving cell..."
          className="flex-1 rounded-lg border border-[#223C68] bg-[#0B172C] px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-[#B2D235] focus:outline-none"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          className="rounded-lg bg-[#B2D235] p-2 text-[#061326] hover:bg-[#C5E443] disabled:opacity-40"
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </form>
    </div>
  );
}
