"use client";

import React, { useState } from "react";
import { Mic, MicOff } from "lucide-react";
import { useToast } from "@/components/providers/AppProviders";

interface SpeechRecognitionResultEventLike {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

interface SpeechRecognitionInstanceLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((ev: SpeechRecognitionResultEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

export function VoiceSearchButton({
  onTranscript,
  lang = "hi-IN",
  className = "",
}: {
  onTranscript: (text: string) => void;
  lang?: string;
  className?: string;
}) {
  const { pushToast } = useToast();
  const [listening, setListening] = useState(false);

  function handleVoice() {
    if (typeof window === "undefined") return;
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstanceLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstanceLike;
    };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) {
      pushToast({
        title: "Voice Search Not Supported",
        description: "Use Chrome/Android keyboard mic or type in Hindi/English.",
        variant: "default",
      });
      return;
    }

    const recognition = new Ctor();
    recognition.lang = lang;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    setListening(true);

    recognition.onresult = (event) => {
      const spoken = event.results?.[0]?.[0]?.transcript?.trim() ?? "";
      if (spoken) {
        onTranscript(spoken);
        pushToast({
          title: `Voice matched: "${spoken}"`,
          variant: "success",
        });
      }
      setListening(false);
    };
    recognition.onerror = () => {
      setListening(false);
      pushToast({
        title: "Voice capture cancelled",
        variant: "default",
      });
    };
    recognition.onend = () => {
      setListening(false);
    };

    try {
      recognition.start();
    } catch {
      setListening(false);
    }
  }

  return (
    <button
      type="button"
      onClick={handleVoice}
      title="Voice Search (Hindi / English)"
      aria-label="Voice Search"
      className={`inline-flex items-center justify-center rounded-full p-1.5 transition cursor-pointer ${
        listening
          ? "bg-rose-100 text-rose-600 animate-pulse"
          : "text-slate-400 hover:bg-slate-100 hover:text-[#5865F2]"
      } ${className}`}
    >
      {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
    </button>
  );
}
