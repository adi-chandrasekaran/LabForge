import { useEffect, useMemo, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Hash, ImagePlus, MessageSquare, Plus, Send, Trash2, Users, X, UserPlus, RefreshCw, Pencil } from "lucide-react";
import ConfirmDialog from "../components/ConfirmDialog";
import {
  createChatChannel,
  createLocalMember,
  createChatMessage,
  deleteChatChannel,
  deleteChatMessage,
  fetchChatChannels,
  fetchChatMessages,
  fetchCurrentUser,
  fetchLabMembers,
  fetchLocalAuthStatus,
  setLocalMemberStatus,
  updateChatChannel,
  updateChatMessage,
  fetchExperimentReferenceOptions,
  fetchWorkflowReferenceOptions,
  uploadChatMessageAttachment,
  type ChatChannelRecord,
  type ChatMessageRecord,
  type LabMemberRecord,
  type UserRecord,
  type ReferenceOptionRecord,
} from "../api";

function formatTimestamp(value?: string) {
  if (!value) {
    return "No activity yet";
  }
  return new Date(value).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

const inputCls =
  "w-full bg-secondary border border-border text-[15px] font-mono text-foreground rounded-sm px-2 py-1.5 focus:outline-none focus:border-[#00c9a7]/50 placeholder:text-muted-foreground/40";

export default function TeamsPage() {
  const [channels, setChannels] = useState<ChatChannelRecord[]>([]);
  const [selectedChannelId, setSelectedChannelId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);
  const [workflowOptions, setWorkflowOptions] = useState<ReferenceOptionRecord[]>([]);
  const [experimentOptions, setExperimentOptions] = useState<ReferenceOptionRecord[]>([]);
  const [loadingChannels, setLoadingChannels] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [channelDialogOpen, setChannelDialogOpen] = useState(false);
  const [creatingChannel, setCreatingChannel] = useState(false);
  const [sendingMessage, setSendingMessage] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [channelForm, setChannelForm] = useState({ name: "", topic: "" });
  const [messageForm, setMessageForm] = useState({
    body: "",
    workflowId: "",
    experimentId: "",
  });
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [members, setMembers] = useState<LabMemberRecord[]>([]);
  const [me, setMe] = useState<UserRecord | null>(null);
  const [localAccounts, setLocalAccounts] = useState(false);
  const [backendMismatch, setBackendMismatch] = useState(false);
  const [memberDialogOpen, setMemberDialogOpen] = useState(false);
  const [memberBusy, setMemberBusy] = useState(false);
  const [memberForm, setMemberForm] = useState({ display_name: "", email: "", role: "phd", password: "" });
  const [editChannel, setEditChannel] = useState<ChatChannelRecord | null>(null);
  const [editChannelForm, setEditChannelForm] = useState({ name: "", topic: "" });
  const [editMessage, setEditMessage] = useState<ChatMessageRecord | null>(null);
  const [editMessageBody, setEditMessageBody] = useState("");
  const [editBusy, setEditBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<
    | { kind: "channel"; channel: ChatChannelRecord }
    | { kind: "message"; message: ChatMessageRecord }
    | null
  >(null);

  const selectedChannel = useMemo(
    () => channels.find((channel) => channel.id === selectedChannelId) ?? null,
    [channels, selectedChannelId],
  );

  useEffect(() => {
    let cancelled = false;

    async function loadTeamsPage() {
      try {
        setLoadingChannels(true);
        setError(null);
        const [nextChannels, nextWorkflowOptions, nextExperimentOptions, nextMembers, currentUser] = await Promise.all([
          fetchChatChannels(),
          fetchWorkflowReferenceOptions(),
          fetchExperimentReferenceOptions(),
          fetchLabMembers(),
          fetchCurrentUser(),
        ]);
        if (cancelled) {
          return;
        }
        setChannels(nextChannels);
        setSelectedChannelId((current) => current ?? nextChannels[0]?.id ?? null);
        setWorkflowOptions(nextWorkflowOptions);
        setExperimentOptions(nextExperimentOptions);
        setMembers(nextMembers);
        setMe(currentUser);
        try {
          const authStatus = await fetchLocalAuthStatus();
          if (!cancelled) { setLocalAccounts(authStatus.backend === "local"); setBackendMismatch(false); }
        } catch {
          if (!cancelled) setBackendMismatch(true);
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : "Failed to load teams");
        }
      } finally {
        if (!cancelled) {
          setLoadingChannels(false);
        }
      }
    }

    void loadTeamsPage();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function loadMessages() {
      if (!selectedChannelId) {
        setMessages([]);
        return;
      }

      try {
        setLoadingMessages(true);
        setError(null);
        const nextMessages = await fetchChatMessages(selectedChannelId);
        if (!cancelled) {
          setMessages(nextMessages);
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : "Failed to load channel messages");
        }
      } finally {
        if (!cancelled) {
          setLoadingMessages(false);
        }
      }
    }

    void loadMessages();
    return () => {
      cancelled = true;
    };
  }, [selectedChannelId]);

  useEffect(() => {
    if (!selectedChannelId) return;
    let cancelled = false;
    const interval = window.setInterval(() => {
      void Promise.all([fetchChatChannels(), fetchChatMessages(selectedChannelId)])
        .then(([nextChannels, nextMessages]) => {
          if (cancelled) return;
          setChannels(nextChannels);
          setMessages(nextMessages);
        })
        .catch(() => { if (!cancelled) setError("Live updates are unavailable. Check your connection and refresh."); });
    }, 5000);
    return () => { cancelled = true; window.clearInterval(interval); };
  }, [selectedChannelId]);

  async function handleCreateMember() {
    setMemberBusy(true);
    setError(null);
    try {
      await createLocalMember(memberForm);
      setMembers(await fetchLabMembers());
      setMemberForm({ display_name: "", email: "", role: "phd", password: "" });
      setMemberDialogOpen(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not add lab member");
    } finally { setMemberBusy(false); }
  }

  async function toggleMember(member: LabMemberRecord) {
    try {
      setError(null);
      await setLocalMemberStatus(member.id, !member.isActive);
      setMembers(await fetchLabMembers());
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not update lab member"); }
  }

  async function saveChannelEdit() {
    if (!editChannel) return;
    setEditBusy(true);
    try {
      const updated = await updateChatChannel(editChannel.id, { name: editChannelForm.name.trim(), topic: editChannelForm.topic.trim() });
      setChannels(current => current.map(channel => channel.id === updated.id ? updated : channel));
      setEditChannel(null);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not edit channel"); }
    finally { setEditBusy(false); }
  }

  async function saveMessageEdit() {
    if (!editMessage || !selectedChannelId) return;
    setEditBusy(true);
    try {
      const updated = await updateChatMessage(selectedChannelId, editMessage, editMessageBody.trim());
      setMessages(current => current.map(message => message.id === updated.id ? updated : message));
      setEditMessage(null);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not edit message"); }
    finally { setEditBusy(false); }
  }

  async function handleCreateChannel() {
    if (!channelForm.name.trim()) {
      return;
    }

    try {
      setCreatingChannel(true);
      setError(null);
      const created = await createChatChannel({
        name: channelForm.name.trim(),
        topic: channelForm.topic.trim(),
      });
      setChannels((current) => [created, ...current]);
      setSelectedChannelId(created.id);
      setChannelDialogOpen(false);
      setChannelForm({ name: "", topic: "" });
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Failed to create channel");
    } finally {
      setCreatingChannel(false);
    }
  }

  async function handleSendMessage() {
    if (!selectedChannelId || !messageForm.body.trim()) {
      return;
    }

    try {
      setSendingMessage(true);
      setError(null);
      const created = await createChatMessage(selectedChannelId, {
        body: messageForm.body.trim(),
        referencedWorkflowId: messageForm.workflowId || undefined,
        referencedExperimentId: messageForm.experimentId || undefined,
      });
      setMessages((current) => [...current, created]);
      setChannels((current) =>
        current.map((channel) =>
          channel.id === selectedChannelId
            ? {
                ...channel,
                messageCount: channel.messageCount + 1,
                lastMessagePreview: created.body.slice(0, 120),
                lastMessageAt: created.createdAt,
              }
            : channel,
        ),
      );
      setMessageForm({ body: "", workflowId: "", experimentId: "" });
      setPendingFile(null);
      if (pendingFile) {
        try {
          const attachment = await uploadChatMessageAttachment(selectedChannelId, created.id, pendingFile);
          setMessages(current => current.map(message => message.id === created.id ? { ...message, attachments: [...message.attachments, attachment] } : message));
        } catch (uploadError) {
          setError(`Message posted, but its image did not upload. ${uploadError instanceof Error ? uploadError.message : "Try again."}`);
        }
      }
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "Failed to send message");
    } finally {
      setSendingMessage(false);
    }
  }

  async function handleDeleteTarget() {
    if (!deleteTarget) {
      return;
    }

    try {
      setDeleteBusy(true);
      setError(null);

      if (deleteTarget.kind === "channel") {
        await deleteChatChannel(deleteTarget.channel.id);
        const nextChannels = channels.filter((channel) => channel.id !== deleteTarget.channel.id);
        setChannels(nextChannels);
        setSelectedChannelId((current) => {
          if (current !== deleteTarget.channel.id) {
            return current;
          }
          return nextChannels[0]?.id ?? null;
        });
        if (selectedChannelId === deleteTarget.channel.id) {
          setMessages([]);
        }
      } else {
        if (!selectedChannelId) {
          throw new Error("Channel context is missing");
        }
        await deleteChatMessage(selectedChannelId, deleteTarget.message.id);
        setMessages((current) => current.filter((message) => message.id !== deleteTarget.message.id));
        setChannels((current) =>
          current.map((channel) =>
            channel.id === selectedChannelId
              ? {
                  ...channel,
                  messageCount: Math.max(0, channel.messageCount - 1),
                  lastMessagePreview:
                    channel.lastMessagePreview === deleteTarget.message.body.slice(0, 120)
                      ? undefined
                      : channel.lastMessagePreview,
                }
              : channel,
          ),
        );
      }
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Failed to delete item");
    } finally {
      setDeleteBusy(false);
      setDeleteTarget(null);
    }
  }

  return (
    <div className="min-h-full bg-background px-7 py-7" style={{ fontFamily: "'JetBrains Mono', monospace" }}>
      <div className="flex items-start justify-between gap-4 mb-6 flex-wrap">
        <div>
          <div className="text-[13px] font-mono tracking-[0.25em] text-muted-foreground mb-1">LAB DISPATCH</div>
          <h1 className="text-xl font-mono font-semibold text-foreground">Teams & Chats</h1>
          <p className="text-[14px] font-mono text-muted-foreground mt-1">
            Shared channels on this LabForge server for workflows, experiments, and troubleshooting notes.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setChannelDialogOpen(true)}
          data-testid="open-new-channel"
          className="flex items-center gap-2 bg-[#00c9a7] hover:bg-[#00b899] text-[#080c12] text-[14px] font-mono font-semibold px-3 py-2 rounded-sm transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          NEW CHANNEL
        </button>
      </div>

      {error && (
        <div className="border border-red-400/25 rounded-sm bg-red-400/10 px-4 py-4 mb-5">
          <div className="text-[14px] font-mono text-red-300">Teams API error</div>
          <div className="text-[14px] font-mono text-red-200/80 mt-1 break-words">{error}</div>
        </div>
      )}
      {backendMismatch && <div role="alert" className="mb-5 rounded-sm border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-[14px] text-amber-200">The backend is still running an older LabForge version. Run <code>make stop</code> and <code>make start</code> from the LabForge source folder, then refresh this page.</div>}

      <div className="grid grid-cols-1 xl:grid-cols-[320px_minmax(0,1fr)] gap-4">
        <aside className="border border-border rounded-sm bg-card min-h-[680px]">
          <div className="px-4 py-4 border-b border-border">
            <div className="flex items-center gap-2 text-[14px] font-mono text-foreground">
              <Users className="w-3.5 h-3.5 text-brand-ink" />
              LAB CHANNELS
            </div>
            <div className="text-[13px] font-mono text-muted-foreground mt-1">
              {channels.length} channel{channels.length !== 1 ? "s" : ""} available
            </div>
          </div>
          <div className="p-2 space-y-2">
            {loadingChannels ? (
              <div className="px-3 py-3 text-[14px] font-mono text-muted-foreground">Loading channels...</div>
            ) : channels.length === 0 ? (
              <div className="px-3 py-6 text-center">
                <Hash className="w-5 h-5 text-muted-foreground mx-auto mb-2" />
                <div className="text-[14px] font-mono text-muted-foreground">No channels yet.</div>
              </div>
            ) : (
              channels.map((channel) => {
                const active = channel.id === selectedChannelId;
                return (
                  <div
                    key={channel.id}
                    className={`group w-full border rounded-sm px-3 py-3 transition-colors ${
                      active
                        ? "border-[#00c9a7]/30 bg-[#00c9a7]/10"
                        : "border-border bg-background hover:bg-secondary"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => setSelectedChannelId(channel.id)}
                        data-testid={`channel-${channel.id}`}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex items-center gap-2 text-[15px] font-mono text-foreground">
                          <Hash className="w-3 h-3 text-brand-ink" />
                          <span className="truncate">{channel.name}</span>
                        </div>
                        <div className="text-[13px] font-mono text-muted-foreground mt-1 line-clamp-2">
                          {channel.topic || "No topic set."}
                        </div>
                      </button>
                      <div className="flex items-start gap-2">
                        <div className="pt-0.5 text-[12px] font-mono text-muted-foreground">{channel.messageCount}</div>
                        {(me?.role === "professor" || channel.createdById === me?.id) && <button type="button" onClick={() => { setEditChannel(channel); setEditChannelForm({ name: channel.name, topic: channel.topic }); }} aria-label={`Edit channel ${channel.name}`} className="text-muted-foreground hover:text-brand-ink"><Pencil className="h-3 w-3" /></button>}
                        {(me?.role === "professor" || channel.createdById === me?.id) && <button
                          type="button"
                          onClick={() => setDeleteTarget({ kind: "channel", channel })}
                          className="flex h-6 w-6 items-center justify-center rounded-sm border border-transparent text-muted-foreground opacity-0 transition-all hover:border-red-400/30 hover:bg-red-500/10 hover:text-red-300 group-hover:opacity-100"
                          aria-label={`Delete channel ${channel.name}`}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>}
                      </div>
                    </div>
                    <div className="text-[12px] font-mono text-muted-foreground mt-2">
                      {formatTimestamp(channel.lastMessageAt)}
                    </div>
                  </div>
                );
              })
            )}
          </div>
          <div className="border-t border-border p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[14px] font-semibold">LAB MEMBERS</div>
              {localAccounts && me?.role === "professor" && <button type="button" onClick={() => setMemberDialogOpen(true)} className="flex items-center gap-1 text-[13px] text-brand-ink"><UserPlus className="h-3 w-3" />ADD</button>}
            </div>
            <div className="mt-2 space-y-2">{members.map(member => <div key={member.id} className="flex items-center justify-between gap-2 text-[13px]"><span>{member.displayName}{member.id === me?.id ? " (you)" : ""}<span className="block text-muted-foreground">{member.role.replaceAll("_", " ")}{!member.isActive ? " · inactive" : localAccounts && !member.canSignIn ? " · no login yet" : ""}</span></span>{localAccounts && me?.role === "professor" && member.id !== me.id && member.canSignIn && <button type="button" onClick={() => void toggleMember(member)} className="text-brand-ink">{member.isActive ? "Deactivate" : "Reactivate"}</button>}</div>)}</div>
            {!localAccounts && <p className="mt-3 text-[13px] text-amber-300">Single-user preview. Start with local accounts to let members sign in separately.</p>}
          </div>
        </aside>

        <section className="border border-border rounded-sm bg-card min-h-[680px] flex flex-col">
          <div className="px-5 py-4 border-b border-border">
            {selectedChannel ? (
              <>
                <div className="flex items-center gap-2 text-[15px] font-mono text-foreground">
                  <MessageSquare className="w-3.5 h-3.5 text-brand-ink" />
                  <span>#{selectedChannel.name}</span>
                </div>
                <div className="text-[14px] font-mono text-muted-foreground mt-1">
                  {selectedChannel.topic || "No topic set for this channel."}
                </div>
                <div className="mt-2 flex items-center gap-1 text-[12px] text-muted-foreground"><RefreshCw className="h-3 w-3" />Updates every 5 seconds</div>
              </>
            ) : (
              <div className="text-[14px] font-mono text-muted-foreground">Choose or create a channel to begin.</div>
            )}
          </div>

          <div className="flex-1 px-5 py-5 space-y-3 overflow-y-auto">
            {!selectedChannel ? (
              <div className="h-full flex items-center justify-center text-[14px] font-mono text-muted-foreground">
                No channel selected.
              </div>
            ) : loadingMessages ? (
              <div className="text-[14px] font-mono text-muted-foreground">Loading messages...</div>
            ) : messages.length === 0 ? (
              <div className="h-full flex items-center justify-center text-[14px] font-mono text-muted-foreground">
                No messages in this channel yet.
              </div>
            ) : (
              messages.map((message) => (
                <article key={message.id} className="group border border-border rounded-sm bg-background px-4 py-3">
                  <div className="flex items-start justify-between gap-3 mb-2">
                    <div>
                      <div className="text-[14px] font-mono text-foreground">
                        {message.authorDisplayName || "Unknown author"}
                      </div>
                      <div className="text-[12px] font-mono text-muted-foreground mt-0.5">
                        {formatTimestamp(message.createdAt)}
                      </div>
                    </div>
                    {(message.referencedWorkflowTitle || message.referencedExperimentTitle) && (
                      <div className="flex flex-wrap gap-1 justify-end">
                        {message.referencedWorkflowTitle && (
                          <span className="text-[12px] font-mono text-cyan-300 border border-cyan-400/20 bg-cyan-400/10 px-1.5 py-0.5 rounded-sm">
                            workflow · {message.referencedWorkflowTitle}
                          </span>
                        )}
                        {message.referencedExperimentTitle && (
                          <span className="text-[12px] font-mono text-violet-300 border border-violet-400/20 bg-violet-400/10 px-1.5 py-0.5 rounded-sm">
                            experiment · {message.referencedExperimentTitle}
                          </span>
                        )}
                      </div>
                    )}
                    {(message.authorId === me?.id || me?.role === "professor") && <button type="button" onClick={() => { setEditMessage(message); setEditMessageBody(message.body); }} aria-label={`Edit message from ${message.authorDisplayName || "Unknown author"}`} className="text-muted-foreground hover:text-brand-ink"><Pencil className="h-3 w-3" /></button>}
                    {(message.authorId === me?.id || me?.role === "professor") && <button
                      type="button"
                      onClick={() => setDeleteTarget({ kind: "message", message })}
                      className="flex h-6 w-6 items-center justify-center rounded-sm border border-transparent text-muted-foreground opacity-0 transition-all hover:border-red-400/30 hover:bg-red-500/10 hover:text-red-300 group-hover:opacity-100"
                      aria-label={`Delete message from ${message.authorDisplayName || "Unknown author"}`}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>}
                  </div>

                  <p className="text-[14px] font-mono text-foreground/90 whitespace-pre-wrap leading-relaxed">
                    {message.body}
                  </p>

                  {message.attachments.length > 0 && (
                    <div className="flex flex-wrap gap-3 mt-3">
                      {message.attachments.map((attachment) => (
                        <a
                          key={attachment.id}
                          href={attachment.downloadUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="border border-border rounded-sm overflow-hidden bg-card hover:border-[#00c9a7]/30 transition-colors"
                        >
                          <img
                            src={attachment.downloadUrl}
                            alt={attachment.filename}
                            className="w-28 h-28 object-cover block"
                          />
                          <div className="px-2 py-1 text-[12px] font-mono text-muted-foreground truncate max-w-28">
                            {attachment.filename}
                          </div>
                        </a>
                      ))}
                    </div>
                  )}
                </article>
              ))
            )}
          </div>

          <div className="border-t border-border px-5 py-4">
            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_180px_180px] gap-2 mb-2">
              <textarea
                data-testid="chat-message-body"
                className={inputCls + " min-h-[96px] resize-none"}
                placeholder="Post a lab update, troubleshooting note, or workflow observation..."
                value={messageForm.body}
                onChange={(event) => setMessageForm((current) => ({ ...current, body: event.target.value }))}
                disabled={!selectedChannel || sendingMessage}
              />
              <select
                data-testid="chat-workflow-reference"
                className={inputCls}
                value={messageForm.workflowId}
                onChange={(event) => setMessageForm((current) => ({ ...current, workflowId: event.target.value }))}
                disabled={!selectedChannel || sendingMessage}
              >
                <option value="">Reference workflow</option>
                {workflowOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
              <select
                data-testid="chat-experiment-reference"
                className={inputCls}
                value={messageForm.experimentId}
                onChange={(event) => setMessageForm((current) => ({ ...current, experimentId: event.target.value }))}
                disabled={!selectedChannel || sendingMessage}
              >
                <option value="">Reference experiment</option>
                {experimentOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-between gap-3 flex-wrap">
              <label className="flex items-center gap-2 text-[14px] font-mono text-muted-foreground cursor-pointer">
                <span className="inline-flex items-center gap-1 border border-border rounded-sm px-2 py-1 hover:bg-secondary transition-colors">
                  <ImagePlus className="w-3 h-3" />
                  ATTACH IMAGE
                </span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                  className="hidden"
                  data-testid="chat-attachment-input"
                  onChange={(event) => setPendingFile(event.target.files?.[0] ?? null)}
                  disabled={!selectedChannel || sendingMessage}
                />
                <span>{pendingFile?.name ?? "Optional"}</span>
              </label>

              <button
                type="button"
                onClick={() => void handleSendMessage()}
                data-testid="chat-send-message"
                disabled={!selectedChannel || !messageForm.body.trim() || sendingMessage}
                className="flex items-center gap-2 bg-[#00c9a7] hover:bg-[#00b899] disabled:opacity-40 text-[#080c12] text-[14px] font-mono font-semibold px-3 py-2 rounded-sm transition-colors"
              >
                <Send className="w-3.5 h-3.5" />
                {sendingMessage ? "POSTING..." : "POST MESSAGE"}
              </button>
            </div>
          </div>
        </section>
      </div>

      <Dialog.Root open={channelDialogOpen} onOpenChange={setChannelDialogOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 bg-black/50 z-50" />
          <Dialog.Content
            className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-50 w-[420px] max-w-[95vw] bg-background border border-border rounded-sm shadow-2xl p-5"
            style={{ fontFamily: "'JetBrains Mono', monospace" }}
          >
            <div className="flex items-center justify-between mb-4">
              <div className="text-xs font-mono text-foreground font-medium">NEW CHANNEL</div>
              <button type="button" onClick={() => setChannelDialogOpen(false)}>
                <X className="w-3.5 h-3.5 text-muted-foreground" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <div className="text-[13px] font-mono tracking-widest text-muted-foreground mb-1">CHANNEL NAME *</div>
                <input
                  data-testid="new-channel-name"
                  className={inputCls}
                  placeholder="e.g. anc2-troubleshooting"
                  value={channelForm.name}
                  onChange={(event) => setChannelForm((current) => ({ ...current, name: event.target.value }))}
                />
              </div>
              <div>
                <div className="text-[13px] font-mono tracking-widest text-muted-foreground mb-1">TOPIC</div>
                <textarea
                  data-testid="new-channel-topic"
                  className={inputCls + " min-h-[72px] resize-none"}
                  placeholder="What should this channel be used for?"
                  value={channelForm.topic}
                  onChange={(event) => setChannelForm((current) => ({ ...current, topic: event.target.value }))}
                />
              </div>
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setChannelDialogOpen(false)}
                  className="flex-1 text-[14px] font-mono text-muted-foreground border border-border rounded-sm py-1.5 hover:bg-secondary transition-colors"
                >
                  CANCEL
                </button>
                <button
                  type="button"
                  disabled={!channelForm.name.trim() || creatingChannel}
                  onClick={() => void handleCreateChannel()}
                  data-testid="confirm-create-channel"
                  className="flex-1 text-[14px] font-mono text-[#080c12] bg-[#00c9a7] hover:bg-[#00b899] disabled:opacity-40 rounded-sm py-1.5 font-semibold transition-colors"
                >
                  {creatingChannel ? "CREATING..." : "CREATE CHANNEL"}
                </button>
              </div>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <Dialog.Root open={memberDialogOpen} onOpenChange={setMemberDialogOpen}>
        <Dialog.Portal><Dialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[420px] max-w-[95vw] -translate-x-1/2 -translate-y-1/2 rounded border border-border bg-background p-5 shadow-2xl">
            <Dialog.Title className="text-sm font-semibold">Add a lab member</Dialog.Title>
            <Dialog.Description className="mt-2 text-[14px] text-muted-foreground">Create an account on this LabForge server. Share the temporary password privately and ask the member to sign in.</Dialog.Description>
            <form onSubmit={event => { event.preventDefault(); void handleCreateMember(); }} className="mt-4 space-y-3">
              <label className="block text-[14px]">Name<input required maxLength={120} className={inputCls + " mt-1"} value={memberForm.display_name} onChange={event => setMemberForm({ ...memberForm, display_name: event.target.value })} /></label>
              <label className="block text-[14px]">Email<input required type="email" className={inputCls + " mt-1"} value={memberForm.email} onChange={event => setMemberForm({ ...memberForm, email: event.target.value })} /></label>
              <label className="block text-[14px]">Role<select className={inputCls + " mt-1"} value={memberForm.role} onChange={event => setMemberForm({ ...memberForm, role: event.target.value })}><option value="phd">PhD student</option><option value="post_doc">Postdoc</option><option value="professor">Professor</option><option value="student">Student</option><option value="intern">Intern</option></select></label>
              <label className="block text-[14px]">Initial password<input required type="password" minLength={12} maxLength={256} className={inputCls + " mt-1"} value={memberForm.password} onChange={event => setMemberForm({ ...memberForm, password: event.target.value })} /></label>
              <div className="flex justify-end gap-2"><button type="button" onClick={() => setMemberDialogOpen(false)} className="rounded border border-border px-3 py-2 text-[14px]">Cancel</button><button disabled={memberBusy} className="rounded bg-[#00c9a7] px-3 py-2 text-[14px] font-semibold text-[#080c12] disabled:opacity-50">{memberBusy ? "Adding…" : "Create account"}</button></div>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <Dialog.Root open={!!editChannel} onOpenChange={open => { if (!open) setEditChannel(null); }}>
        <Dialog.Portal><Dialog.Overlay className="fixed inset-0 z-50 bg-black/60" /><Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[420px] max-w-[95vw] -translate-x-1/2 -translate-y-1/2 rounded border border-border bg-background p-5 shadow-2xl"><Dialog.Title className="text-sm font-semibold">Edit channel</Dialog.Title><form onSubmit={event => { event.preventDefault(); void saveChannelEdit(); }} className="mt-4 space-y-3"><label className="block text-[14px]">Name<input required maxLength={80} className={inputCls + " mt-1"} value={editChannelForm.name} onChange={event => setEditChannelForm({ ...editChannelForm, name: event.target.value })} /></label><label className="block text-[14px]">Topic<textarea maxLength={500} className={inputCls + " mt-1"} value={editChannelForm.topic} onChange={event => setEditChannelForm({ ...editChannelForm, topic: event.target.value })} /></label><button disabled={editBusy} className="rounded bg-[#00c9a7] px-3 py-2 text-[14px] font-semibold text-[#080c12]">Save channel</button></form></Dialog.Content></Dialog.Portal>
      </Dialog.Root>
      <Dialog.Root open={!!editMessage} onOpenChange={open => { if (!open) setEditMessage(null); }}>
        <Dialog.Portal><Dialog.Overlay className="fixed inset-0 z-50 bg-black/60" /><Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[420px] max-w-[95vw] -translate-x-1/2 -translate-y-1/2 rounded border border-border bg-background p-5 shadow-2xl"><Dialog.Title className="text-sm font-semibold">Edit message</Dialog.Title><form onSubmit={event => { event.preventDefault(); void saveMessageEdit(); }} className="mt-4 space-y-3"><label className="block text-[14px]">Message<textarea required maxLength={10000} className={inputCls + " mt-1 min-h-28"} value={editMessageBody} onChange={event => setEditMessageBody(event.target.value)} /></label><button disabled={editBusy || !editMessageBody.trim()} className="rounded bg-[#00c9a7] px-3 py-2 text-[14px] font-semibold text-[#080c12]">Save message</button></form></Dialog.Content></Dialog.Portal>
      </Dialog.Root>
      <ConfirmDialog
        open={!!deleteTarget}
        title={deleteTarget?.kind === "channel" ? "Delete channel?" : "Delete message?"}
        description={
          deleteTarget?.kind === "channel"
            ? `This will permanently delete #${deleteTarget.channel.name} and its saved discussion history.`
            : deleteTarget
              ? "This will permanently delete the selected message."
              : ""
        }
        confirmLabel="Delete"
        destructive
        busy={deleteBusy}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteTarget(null);
          }
        }}
        onConfirm={() => void handleDeleteTarget()}
      />
    </div>
  );
}
