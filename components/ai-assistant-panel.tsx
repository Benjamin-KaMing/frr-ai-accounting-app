"use client";

import { useRef, useState } from "react";
import type { AppUser } from "@/components/workbench-client";

type ChatMessage = {
  role: "user" | "assistant";
  content: string;
};

export function AiAssistantPanel({ currentUser }: { currentUser: AppUser }) {
  const chatInputRef = useRef<HTMLInputElement | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: "assistant",
      content: "I can read tickets, transactions, and MIC approvals from the database. Try: What approvals are pending?"
    }
  ]);
  const [status, setStatus] = useState<"idle" | "sending" | "error">("idle");

  async function sendMessage() {
    const message = chatInputRef.current?.value.trim() ?? "";
    if (!message || status === "sending") return;

    setMessages((current) => [...current, { role: "user", content: message }]);
    if (chatInputRef.current) chatInputRef.current.value = "";
    setStatus("sending");

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-User-Id": currentUser.id },
        body: JSON.stringify({ message })
      });

      if (!response.ok) throw new Error(`Chat API returned ${response.status}`);

      const data = await response.json();
      setMessages((current) => [...current, { role: "assistant", content: data.reply ?? "No response returned." }]);
      setStatus("idle");
    } catch {
      setMessages((current) => [...current, { role: "assistant", content: "I could not reach the chat backend." }]);
      setStatus("error");
    }
  }

  return (
    <aside className="aiPanel" aria-label="AI finance chat">
      <div className="chatBox">
        <div className="chatHeader">
          <div>
            <p className="eyebrow">Database chat</p>
            <h2>AI Chat</h2>
          </div>
          <span className="statusPill">{currentUser.name}</span>
        </div>
        <div className="chatMessages">
          {messages.map((message, index) => (
            <div className={`chatTurn ${message.role}`} key={`${message.role}-${index}`}>
              <div className="chatAvatar">{message.role === "assistant" ? "AI" : "You"}</div>
              <div className="chatMessage">{message.content}</div>
            </div>
          ))}
          {status === "sending" ? (
            <div className="chatTurn assistant">
              <div className="chatAvatar">AI</div>
              <div className="chatMessage typingDots">
                <span />
                <span />
                <span />
              </div>
            </div>
          ) : null}
        </div>
        <form
          className="chatForm"
          onSubmit={(event) => {
            event.preventDefault();
            sendMessage();
          }}
        >
          <input
            aria-label="Ask AI assistant"
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                sendMessage();
              }
            }}
            placeholder="Ask about tickets, transactions, or approvals"
            ref={chatInputRef}
            type="text"
          />
          <button
            aria-label="Send message"
            className="primaryButton chatSendButton"
            disabled={status === "sending"}
            title="Send message"
            type="submit"
          >
            <span className="sendGlyph" aria-hidden="true" />
          </button>
        </form>
        <p className="chatHint">
          {currentUser.role === "MIC_FINANCE"
            ? "Actions: /approve approvalId, /reject approvalId, /clarify approvalId"
            : "Normal user scope: the chat only reads your own ticket records."}
        </p>
      </div>
    </aside>
  );
}
