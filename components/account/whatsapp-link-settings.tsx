"use client";

import { useEffect, useState, type FormEvent } from "react";
import type {
  StartWhatsAppLinkHttpResult,
  WhatsAppLinkState,
} from "@/modules/whatsapp/whatsapp-linking.types";

const endpoint = "/api/auth/whatsapp/link";
const internationalNumber = /^\+[1-9][0-9]{7,14}$/;
const businessNumber = process.env.NEXT_PUBLIC_WHATSAPP_BUSINESS_NUMBER;
const refreshError = "No pudimos consultar la vinculación. Intenta actualizar el estado.";

type LinkViewState = Omit<WhatsAppLinkState, "challenge"> & {
  challenge: Omit<NonNullable<WhatsAppLinkState["challenge"]>, "attemptsRemaining"> | null;
};

async function readState(signal?: AbortSignal): Promise<WhatsAppLinkState> {
  const timeout = AbortSignal.timeout(8_000);
  const response = await fetch(endpoint, {
    cache: "no-store",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) throw new Error(refreshError);
  return (await response.json()).data;
}

export function WhatsAppLinkSettings() {
  const [state, setState] = useState<LinkViewState>();
  const [phone, setPhone] = useState("");
  const [message, setMessage] = useState<{ id: string; text: string }>();
  const [copyFeedback, setCopyFeedback] = useState<{ id: string; copied: boolean }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const challenge = state?.challenge;
  const pending = !state?.link && challenge?.status === "PENDING";
  const expiresAt = pending ? challenge.expiresAt : undefined;
  const configured = Boolean(businessNumber && internationalNumber.test(businessNumber));

  useEffect(() => {
    const controller = new AbortController();
    void readState(controller.signal).then(
      (result) => { if (!controller.signal.aborted) setState(result); },
      () => { if (!controller.signal.aborted) setError(refreshError); },
    );
    return () => controller.abort();
  }, []);

  const pendingId = pending ? challenge.id : undefined;
  useEffect(() => {
    if (!expiresAt || !pendingId || busy) return;
    const deadline = Date.parse(expiresAt);
    if (!Number.isFinite(deadline)) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;

    function schedule() {
      timer = setTimeout(() => void check(), Math.max(0, Math.min(5_000, deadline - Date.now())));
    }

    async function check() {
      const reachedDeadline = Date.now() >= deadline;
      try {
        const result = await readState(controller.signal);
        if (controller.signal.aborted) return;
        setState(result);
        if (result.link || result.challenge?.id !== pendingId || result.challenge?.status !== "PENDING") {
          setMessage(undefined);
          return;
        }
      } catch {
        if (controller.signal.aborted) return;
      }
      // A request started before expiry can still return PENDING after expiry.
      if (reachedDeadline) {
        setMessage(undefined);
        setError("Terminó la espera automática. Actualiza el estado para comprobar el resultado.");
        return;
      }
      schedule();
    }

    schedule();
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [busy, expiresAt, pendingId]);

  async function refresh() {
    setBusy(true);
    setError("");
    try {
      const result = await readState();
      setState(result);
      if (result.link || result.challenge?.status !== "PENDING" || result.challenge.id !== message?.id) {
        setMessage(undefined);
      }
    } catch {
      setError(refreshError);
    } finally {
      setBusy(false);
    }
  }

  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!configured || busy || pending || !state || state.link) return;
    const phoneNumber = phone.trim().replace(/[ ()-]/g, "");
    if (!internationalNumber.test(phoneNumber)) {
      setError("Escribe el número con + y el código de país, sin extensiones.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phoneNumber, idempotencyKey: crypto.randomUUID() }),
        signal: AbortSignal.timeout(8_000),
      });
      const { data }: { data?: StartWhatsAppLinkHttpResult } = await response.json();
      if (response.status === 201 && data?.status === "PENDING") {
        setState({
          link: null,
          challenge: { id: data.challengeId, status: "PENDING", expiresAt: data.expiresAt },
        });
        setPhone("");
        setMessage({ id: data.challengeId, text: data.verificationMessage });
      } else if (data?.status === "ALREADY_LINKED" || data?.status === "RESTART_REQUIRED") {
        setState(await readState());
      } else {
        setError(data?.status === "RATE_LIMITED"
          ? "Espera unos minutos antes de solicitar otra vinculación."
          : "No pudimos iniciar la vinculación. Comprueba el número y vuelve a intentarlo.");
      }
    } catch {
      setError("No pudimos confirmar la solicitud. Actualiza el estado antes de intentarlo de nuevo.");
      setState(undefined);
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    if (!pendingId || busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(endpoint, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challengeId: pendingId }),
        signal: AbortSignal.timeout(8_000),
      });
      if (!response.ok && response.status !== 404) throw new Error();
      setMessage(undefined);
      setState(await readState());
    } catch {
      setError("No pudimos confirmar la cancelación. Actualiza el estado.");
    } finally {
      setBusy(false);
    }
  }

  const pendingMessage = pending && message?.id === challenge.id ? message : undefined;
  const whatsappUrl = configured && pendingMessage
    ? `https://wa.me/${businessNumber?.slice(1)}?text=${encodeURIComponent(pendingMessage.text)}`
    : undefined;
  const copyStatus = pendingMessage && copyFeedback?.id === pendingMessage.id ? copyFeedback : undefined;

  async function copyMessage() {
    if (!pendingMessage || !expiresAt || Date.now() >= Date.parse(expiresAt)) return;
    try {
      await navigator.clipboard.writeText(pendingMessage.text);
      setCopyFeedback({ id: pendingMessage.id, copied: true });
    } catch {
      setCopyFeedback({ id: pendingMessage.id, copied: false });
    }
  }

  return (
    <section className="household-section" aria-labelledby="whatsapp-link-title">
      <div className="section-heading">
        <div><p className="eyebrow">CUENTA</p><h2 id="whatsapp-link-title">WhatsApp</h2></div>
        <button className="refresh" type="button" onClick={() => void refresh()} disabled={busy}>Actualizar estado</button>
      </div>
      {error && <p className="alert" role="alert">{error}</p>}
      {!state && !error && <p role="status">Consultando la vinculación…</p>}
      {state?.link && <p role="status">WhatsApp vinculado y verificado · Vínculo ••••{state.link.id.slice(-4)}</p>}
      {pending && (
        <>
          <p role="status">Verificación pendiente. Vence el{" "}
            <time dateTime={challenge.expiresAt}>{new Date(challenge.expiresAt).toLocaleString("es")}</time>.
          </p>
          {whatsappUrl
            ? <p><a href={whatsappUrl} target="_blank" rel="noopener noreferrer">Abrir WhatsApp y enviar el mensaje</a></p>
            : <p className="muted">Si ya enviaste el mensaje, actualiza el estado. Si necesitas un enlace nuevo, cancela esta solicitud.</p>}
          {pendingMessage && (
            <>
              <button className="refresh" type="button" disabled={busy} onClick={() => void copyMessage()}>
                Copiar mensaje de vinculación
              </button>
              {copyStatus?.copied && <p role="status">Mensaje copiado. Pégalo en tu chat con HouseMate.</p>}
              {copyStatus && !copyStatus.copied && (
                <label>Copia el mensaje y pégalo en tu chat con HouseMate
                  <textarea readOnly value={pendingMessage.text} onFocus={(event) => event.currentTarget.select()} />
                </label>
              )}
            </>
          )}
          <button className="refresh" type="button" disabled={busy} onClick={() => void cancel()}>Cancelar solicitud</button>
        </>
      )}
      {state && !state.link && !pending && (
        <>
          <p role="status">{challenge?.status === "EXPIRED" ? "La solicitud venció." : "WhatsApp sin vincular."}</p>
          {challenge?.status === "EXHAUSTED" && <p>Se agotaron los intentos de la solicitud anterior.</p>}
          {configured ? (
            <form className="invite-form" onSubmit={start}>
              <label>Número de WhatsApp
                <input type="tel" autoComplete="tel" placeholder="+57…" required maxLength={64} disabled={busy}
                  value={phone} onChange={(event) => setPhone(event.target.value)} />
              </label>
              <button className="primary" disabled={busy} type="submit">Vincular WhatsApp</button>
            </form>
          ) : <p>La vinculación todavía no está disponible.</p>}
        </>
      )}
    </section>
  );
}
