import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import CodeMirror from '@uiw/react-codemirror';
import { html as htmlLang } from '@codemirror/lang-html';
import CommentThread from '../components/CommentThread';
import MentionTextarea from '../components/MentionTextarea';
import ProfileAvatar from '../components/ProfileAvatar';
import RoleBadges from '../components/RoleBadges';
import SandboxPreview from '../components/SandboxPreview';
import CodeEditor from '../components/CodeEditor';
import { signIn, useAuth } from '../lib/AuthContext';
import { supabase } from '../lib/supabase';

const discussionTabs = [
  { id: 'help', label: 'Help Requests' },
  { id: 'questions', label: 'Questions' },
  { id: 'tips_thanks', label: 'Comments' },
];

const projectTabs = [
  { id: 'about', label: 'About' },
  { id: 'documentation', label: 'Documentation' },
  { id: 'spin-offs', label: 'Spin-offs' },
  { id: 'guidelines', label: 'Guidelines' },
];

function getProfile(profiles) {
  return Array.isArray(profiles) ? profiles[0] : profiles;
}

function buildThreads(comments) {
  const threads = comments.map(comment => ({ ...comment, replies: [] }));
  const byId = new Map(threads.map(comment => [comment.id, comment]));
  const roots = [];

  for (const comment of threads) {
    let root = comment;
    const visited = new Set();
    while (root.parent_id && byId.has(root.parent_id) && !visited.has(root.id)) {
      visited.add(root.id);
      root = byId.get(root.parent_id);
    }

    if (root.id === comment.id) roots.push(comment);
    else root.replies.push(comment);
  }

  return roots;
}

function isProjectRecord(value) {
  if (!value || typeof value !== 'object') return false;
  const project = value;
  if (typeof project.id !== 'string' || typeof project.title !== 'string') return false;
  if (typeof project.author_id !== 'string' || typeof project.is_published !== 'boolean') return false;
  if (!project.code || typeof project.code !== 'object') return false;
  const code = project.code;
  if (code.format === 'single') return typeof code.source === 'string';
  return typeof code.html === 'string' && typeof code.css === 'string' && typeof code.js === 'string';
}

export default function Project() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { session, loading: authLoading } = useAuth();
  const [project, setProject] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [discussionTab, setDiscussionTab] = useState('tips_thanks');
  const [projectTab, setProjectTab] = useState('about');
  const [discussionData, setDiscussionData] = useState({ key: '', comments: [], error: '' });
  const [spinOffData, setSpinOffData] = useState({ key: '', projects: [], error: '' });
  const [commentSort, setCommentSort] = useState('recent');
  const [commentText, setCommentText] = useState('');
  const [replyTo, setReplyTo] = useState(null);
  const [discussionActionError, setDiscussionActionError] = useState('');
  const [discussionRefresh, setDiscussionRefresh] = useState(0);
  const [moderatorCheck, setModeratorCheck] = useState({ userId: null, isModerator: false, error: '' });
  const [submittingComment, setSubmittingComment] = useState(false);
  const [pendingVote, setPendingVote] = useState('');
  const [deletingCommentId, setDeletingCommentId] = useState('');
  const [editingCommentId, setEditingCommentId] = useState('');
  const [editingCommentText, setEditingCommentText] = useState('');
  const [submittingEdit, setSubmittingEdit] = useState(false);
  const [previewVersion, setPreviewVersion] = useState(0);
  const [spinning, setSpinning] = useState(false);//For the restart icon spinning
  const [settingOpen, setSettingOpen] = useState(false);
  const [settingTitle, setSettingTitle] = useState('');
  const [settingPublished, setSettingPublished] = useState(false);
  const [settingSaving, setSettingSaving] = useState(false);
  const [settingDeleting, setSettingDeleting] = useState(false);
  const [settingError, setSettingError] = useState('');
  const discussionSectionRef = useRef(null);
  const currentUserId = session?.user.id ?? null;
  const projectId = project?.id;
  // const votes = project?.votes ?? []; (contains users that )
  // const vote_count = votes.length || 0;
  const [votedProjectId, setVotedProjectId] = useState(null);
  const voted = Boolean(currentUserId && projectId && votedProjectId === projectId);
  const canDiscuss = Boolean(project?.is_published);
  const canStartHelpRequest = Boolean(currentUserId && project?.author_id === currentUserId);
  const discussionKey = `${projectId ?? ''}:${discussionTab}:${discussionRefresh}`;
  const hasDiscussionData = discussionData.key === discussionKey;
  const hasSpinOffData = spinOffData.key === projectId;
  const comments = hasDiscussionData ? discussionData.comments : [];
  const commentsLoading = Boolean(projectId && canDiscuss && !hasDiscussionData);
  const discussionLoadError = hasDiscussionData ? discussionData.error : '';
  const discussionError = discussionActionError || discussionLoadError;
  const isModerator = Boolean(currentUserId && moderatorCheck.userId === currentUserId && moderatorCheck.isModerator);
  const moderatorError = currentUserId && moderatorCheck.userId === currentUserId ? moderatorCheck.error : '';

  useEffect(() => {
    if (!settingOpen) return;

    function handleEscape(event) {
      if (event.key === 'Escape' && !settingSaving) setSettingOpen(false);
    }

    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [settingOpen, settingSaving]);

  useEffect(() => {
    if (authLoading) return;
    let active = true;

    async function loadProject() {
      if (!id) {
        setError('This project link is missing an ID.');
        setLoading(false);
        return;
      }

      const { data, error: queryError } = await supabase.from('projects')
        .select('id,title,author_id,is_published,vote_count,code,profiles(id,username,project_moderators(role))')
        .eq('id', id)
        .maybeSingle();

      if (!active) return;
      if (queryError) {
        setError(queryError.message);
      } else if (!data || !isProjectRecord(data) ||
        (!data.is_published && data.author_id !== session?.user.id)) {
        setError('This project doesn’t exist or isn’t available to you.');
      } else {
        setProject(data);
      }
      setLoading(false);
    }

    void loadProject();
    return () => { active = false; };
  }, [authLoading, id, session?.user.id]);

  useEffect(() => {
    if (!projectId || projectTab !== 'spin-offs') return;
    let active = true;

    supabase.from('projects')
      .select('id,title,author_id,created_at,thumbnail:code->>thumbnail,profiles(username)')
      .eq('parent_project_id', projectId)
      .eq('is_published', true)
      .order('created_at', { ascending: false })
      .then(({ data, error: queryError }) => {
        if (!active) return;
        setSpinOffData({
          key: projectId,
          projects: queryError ? [] : data ?? [],
          error: queryError?.message ?? '',
        });
      })
      .catch(loadError => {
        if (!active) return;
        setSpinOffData({
          key: projectId,
          projects: [],
          error: loadError instanceof Error ? loadError.message : String(loadError),
        });
      });

    return () => { active = false; };
  }, [projectId, projectTab]);

  useEffect(() => {
    if (!projectId || !canDiscuss) return;
    let active = true;

    let query = supabase.from('project_comments')
      .select('id,project_id,author_id,parent_id,category,body,upvotes,downvotes,created_at,profiles(username,avatar_url,project_moderators(role)),project_comment_votes(value)')
      .eq('project_id', projectId);
    query = discussionTab === 'tips_thanks'
      ? query.in('category', ['tips', 'thanks'])
      : query.eq('category', discussionTab);

    query.order('created_at', { ascending: true })
      .then(({ data, error: queryError }) => {
        if (!active) return;
        setDiscussionData({
          key: discussionKey,
          comments: queryError ? [] : data ?? [],
          error: queryError?.message ?? '',
        });
      })
      .catch(loadError => {
        if (!active) return;
        setDiscussionData({
          key: discussionKey,
          comments: [],
          error: loadError instanceof Error ? loadError.message : String(loadError),
        });
      });

    return () => { active = false; };
  }, [projectId, canDiscuss, discussionTab, discussionRefresh, discussionKey]);

  useEffect(() => {
    if (!currentUserId) return;
    let active = true;

    supabase.rpc('is_project_moderator')
      .then(({ data, error: queryError }) => {
        if (!active) return;
        setModeratorCheck({
          userId: currentUserId,
          isModerator: data === true,
          error: queryError?.message ?? '',
        });
      })
      .catch(checkError => {
        if (active) {
          setModeratorCheck({
            userId: currentUserId,
            isModerator: false,
            error: checkError instanceof Error ? checkError.message : String(checkError),
          });
        }
      });

    return () => { active = false; };
  }, [currentUserId]);

  useEffect(() => {
    if (!projectId || !currentUserId) return;
    let active = true;
    supabase.from('project_votes')
      .select('project_id')
      .eq('project_id', projectId)
      .eq('user_id', currentUserId)
      .maybeSingle()
      .then(({ data }) => {
        if (active) setVotedProjectId(data ? projectId : null);
      });
    return () => { active = false; };
  }, [projectId, currentUserId]);

  async function startDiscussionSignIn() {
    try {
      const { error: signInError } = await signIn('github');
      if (signInError) setDiscussionActionError(signInError.message);
    } catch (signInError) {
      setDiscussionActionError(signInError instanceof Error ? signInError.message : String(signInError));
    }
  }

  async function voteUpProject () {
    if (!project) return;
    if (!session) {
      await startDiscussionSignIn();
      return;
    }
    if (voted) return;

    // Optimistic: the button locks right away, then we confirm with the database
    setVotedProjectId(project.id);
    const { error: voteError } = await supabase.from('project_votes')
      .insert({ project_id: project.id, user_id: session.user.id });

    // 23505 = already voted (primary key), so the vote is there either way
    if (voteError && voteError.code !== '23505') {
      setVotedProjectId(null);
      setDiscussionActionError(voteError.message);
      return;
    }
    if (!voteError) {
      setProject(current => current && ({ ...current, vote_count: (current.vote_count ?? 0) + 1 }));
    }
  }

  async function submitComment(event) {
    event.preventDefault();
    if (!session) {
      await startDiscussionSignIn();
      return;
    }

    const body = commentText.trim();
    if (!body) return;
    setSubmittingComment(true);
    setDiscussionActionError('');

    try {
      const { error: insertError } = await supabase.from('project_comments').insert({
        project_id: project.id,
        author_id: session.user.id,
        parent_id: replyTo?.id ?? null,
        category: replyTo?.category ?? (discussionTab === 'tips_thanks' ? 'tips' : discussionTab),
        body,
      });

      if (insertError) {
        setDiscussionActionError(insertError.message);
      } else {
        setCommentText('');
        setReplyTo(null);
        setDiscussionRefresh(version => version + 1);
      }
    } catch (insertError) {
      setDiscussionActionError(insertError instanceof Error ? insertError.message : String(insertError));
    } finally {
      setSubmittingComment(false);
    }
  }

  async function voteOnComment(comment, value) {
    if (!session) {
      await startDiscussionSignIn();
      return;
    }

    setPendingVote(comment.id);
    setDiscussionActionError('');
    const currentVote = comment.project_comment_votes?.[0]?.value;

    try {
      let result;
      if (currentVote === value) {
        result = await supabase.from('project_comment_votes')
          .delete()
          .eq('comment_id', comment.id)
          .eq('user_id', session.user.id);
      } else if (currentVote === 1 || currentVote === -1) {
        result = await supabase.from('project_comment_votes')
          .update({ value })
          .eq('comment_id', comment.id)
          .eq('user_id', session.user.id);
      } else {
        result = await supabase.from('project_comment_votes')
          .insert({ comment_id: comment.id, user_id: session.user.id, value });
      }

      if (result.error) {
        setDiscussionActionError(result.error.message);
      } else {
        setDiscussionRefresh(version => version + 1);
      }
    } catch (voteError) {
      setDiscussionActionError(voteError instanceof Error ? voteError.message : String(voteError));
    } finally {
      setPendingVote('');
    }
  }

  async function deleteComment(comment) {
    if (!isModerator && comment.author_id !== currentUserId) return;
    if (!window.confirm('Delete this comment and its replies?')) return;

    setDeletingCommentId(comment.id);
    setDiscussionActionError('');
    try {
      const { error: deleteError } = await supabase.from('project_comments')
        .delete()
        .eq('id', comment.id);

      if (deleteError) {
        setDiscussionActionError(deleteError.message);
      } else {
        setDiscussionRefresh(version => version + 1);
      }
    } catch (deleteError) {
      setDiscussionActionError(deleteError instanceof Error ? deleteError.message : String(deleteError));
    } finally {
      setDeletingCommentId('');
    }
  }

  async function editComment(comment) {
    if (comment.author_id !== currentUserId) return;
    setEditingCommentId(comment.id);
    setEditingCommentText(comment.body);
  }

  function cancelCommentEdit() {
    setEditingCommentId('');
    setEditingCommentText('');
  }

  async function submitCommentEdit(event, comment) {
    event.preventDefault();
    const body = editingCommentText.trim();
    if (!body || comment.author_id !== currentUserId) return;

    setSubmittingEdit(true);
    setDiscussionActionError('');
    try {
      const { error: updateError } = await supabase.from('project_comments')
        .update({ body })
        .eq('id', comment.id);

      if (updateError) {
        setDiscussionActionError(updateError.message);
      } else {
        cancelCommentEdit();
        setDiscussionRefresh(version => version + 1);
      }
    } catch (updateError) {
      setDiscussionActionError(updateError instanceof Error ? updateError.message : String(updateError));
    } finally {
      setSubmittingEdit(false);
    }
  }

  function replyToComment(comment) {
    if (!session) {
      void startDiscussionSignIn();
      return;
    }
    setReplyTo(comment);
    setCommentText('');
  }

  function openHelpRequests() {
    setDiscussionTab('help');
    setReplyTo(null);
    setCommentText('');
    setDiscussionActionError('');
    window.requestAnimationFrame(() => {
      discussionSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  function openSettings() {
    setSettingTitle(project.title);
    setSettingPublished(project.is_published);
    setSettingError('');
    setSettingOpen(true);
  }

  function closeSettings() {
    if (!settingSaving && !settingDeleting) setSettingOpen(false);
  }

  async function saveSettings(event) {
    event.preventDefault();

    if (!session || currentUserId !== project.author_id) {
      setSettingError('Only the project owner can change these settings.');
      return;
    }

    const title = settingTitle.trim() || project.title;
    setSettingSaving(true);
    setSettingError('');

    try {
      const { data, error: updateError } = await supabase.from('projects')
        .update({ title, is_published: settingPublished })
        .eq('id', project.id)
        .eq('author_id', session.user.id)
        .select('id,title,is_published')
        .maybeSingle();

      if (updateError) throw new Error(updateError.message);
      if (!data) throw new Error('The project settings could not be saved.');

      setProject(current => ({ ...current, title: data.title, is_published: data.is_published }));
      setSettingOpen(false);
    } catch (saveError) {
      setSettingError(saveError instanceof Error ? saveError.message : String(saveError));
    } finally {
      setSettingSaving(false);
    }
  }

  async function deleteProject() {
    if (!session || currentUserId !== project.author_id) {
      setSettingError('Only the project owner can delete this project.');
      return;
    }
    if (!window.confirm(`Delete "${project.title}"? This cannot be undone.`)) return;

    setSettingDeleting(true);
    setSettingError('');

    try {
      const { data, error: deleteError } = await supabase.from('projects')
        .delete()
        .eq('id', project.id)
        .eq('author_id', session.user.id)
        .select('id')
        .maybeSingle();

      if (deleteError) throw new Error(deleteError.message);
      if (!data) throw new Error('The project could not be deleted.');

      setSettingOpen(false);
      navigate('/');
    } catch (deleteError) {
      setSettingError(deleteError instanceof Error ? deleteError.message : String(deleteError));
    } finally {
      setSettingDeleting(false);
    }
  }

  const threads = buildThreads(comments);
  const sortedThreads = [...threads].sort((left, right) => {
    const leftTime = new Date(left.created_at).getTime();
    const rightTime = new Date(right.created_at).getTime();
    if (commentSort === 'top') {
      const voteDifference = (right.upvotes - right.downvotes) - (left.upvotes - left.downvotes);
      return voteDifference || rightTime - leftTime;
    }
    if (commentSort === 'trending') {
      const trendScore = comment => {
        const ageHours = Math.max(0, (Date.now() - new Date(comment.created_at).getTime()) / 3600000);
        return (comment.upvotes - comment.downvotes + 1) / Math.pow(ageHours + 2, 0.6);
      };
      return trendScore(right) - trendScore(left) || rightTime - leftTime;
    }
    return rightTime - leftTime;
  });

  if (loading) {
    return <main className="project-page"><p className="state-message">Loading project…</p></main>;
  }
  if (error || !project) {
    return (
      <main className="project-page">
        <section className="project-error">
          <h1>Unavailable</h1>
          <p role="alert">{error || 'This project doesn’t exist or isn’t available to you.'}</p>
          <Link className="button-primary" to="/">Browse</Link>
        </section>
      </main>
    );
  }

  function VoteUpButton ({userId, project, voted, vote_count}) {
    const isAuthor = userId === project.author_id;
    return (
      <button 
        className='button-primary' 
        disabled={voted || isAuthor} 
        onClick={voteUpProject}>
        {
          isAuthor && "Votes • " + vote_count || 
          (!voted ? "Vote Up" : "Voted Up!") + " • " + vote_count
        }
      </button>
    );
  }

  return (
    <main className="project-page">
      {settingOpen && (
        <div
          className="project-settings-backdrop"
          role="presentation"
          onMouseDown={event => {
            if (event.target === event.currentTarget) closeSettings();
          }}
        >
          <section
            className="project-settings-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="project-settings-title"
          >
            <div className="project-settings-heading">
              <h2 id="project-settings-title">Project settings</h2>
              <button
                className="discrete-btn project-settings-close"
                type="button"
                aria-label="Close settings"
                onClick={closeSettings}
              >
                <svg aria-hidden="true" viewBox="0 0 24 24">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>

            {currentUserId === project.author_id ? (
              <form className="project-settings-form" onSubmit={saveSettings}>
                <label htmlFor="project-settings-name">Project title</label>
                <input
                  id="project-settings-name"
                  type="text"
                  value={settingTitle}
                  onChange={event => setSettingTitle(event.target.value)}
                  disabled={settingSaving}
                />

                <label className="project-settings-visibility">
                  <span>
                    <strong>Published</strong>
                    <small>Allow other users to view this project.</small>
                  </span>
                  <input
                    type="checkbox"
                    checked={settingPublished}
                    onChange={event => setSettingPublished(event.target.checked)}
                  />
                </label>

                {settingError && <p className="project-settings-error" role="alert">{settingError}</p>}

                <div className="project-settings-actions">
                  <button
                    className="project-delete-button"
                    type="button"
                    onClick={deleteProject}
                    disabled={settingSaving || settingDeleting}
                  >
                    {settingDeleting ? 'Deleting…' : 'Delete project'}
                  </button>
                  <button
                    className="button-secondary"
                    type="button"
                    onClick={closeSettings}
                    disabled={settingSaving || settingDeleting}
                  >
                    Cancel
                  </button>
                  <button className="button-primary" type="submit" disabled={settingSaving || settingDeleting}>
                    {settingSaving ? 'Saving…' : 'Save'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="project-settings-form">
                <p>Only the project owner can change project settings.</p>
                <div className="project-settings-actions">
                  <button className="button-secondary" type="button" onClick={closeSettings}>
                    Close
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      <CodeEditor project={project} setProject={setProject} currentUserId={currentUserId} openHelpRequests={openHelpRequests} openSettings={openSettings}/>
      
      {project.is_published && (
        <section className="project-lower-section">
          <div className="project-visitor-actions">
            <VoteUpButton userId={currentUserId} project={project} voted={voted} vote_count={project.vote_count ?? 0}/>
          </div>
          <div className="project-main-tabs" role="tablist" aria-label="Program information">
            {projectTabs.map(tab => (
              <button
                className={`project-main-tab${projectTab === tab.id ? ' is-active' : ''}`}
                id={`project-tab-${tab.id}`}
                key={tab.id}
                onClick={() => setProjectTab(tab.id)}
                role="tab"
                aria-selected={projectTab === tab.id}
                aria-controls="project-tab-content"
              >
                {tab.label}
              </button>
            ))}
          </div>
          <div id="project-tab-content" role="tabpanel" aria-labelledby={`project-tab-${projectTab}`}>
          {projectTab === 'about' && <section className="discussion-section" ref={discussionSectionRef}>
          <div className="discussion-tabs" role="tablist" aria-label="Project discussions">
            {discussionTabs.map(tab => (
              <button
                className={`discussion-tab${discussionTab === tab.id ? ' is-active' : ''}`}
                id={`discussion-tab-${tab.id}`}
                key={tab.id}
                onClick={() => {
                  setDiscussionTab(tab.id);
                  setCommentSort('recent');
                  setReplyTo(null);
                  setCommentText('');
                  setDiscussionActionError('');
                }}
                role="tab"
                aria-selected={discussionTab === tab.id}
                aria-controls="discussion-content"
              >
                {tab.label}
              </button>
            ))}
          </div>
          <div className="discussion-content" id="discussion-content" role="tabpanel" aria-labelledby={`discussion-tab-${discussionTab}`}>
            {discussionError && <p className="discussion-error" role="alert">{discussionError}</p>}
            {moderatorError && <p className="discussion-error" role="alert">Moderator check failed: {moderatorError}</p>}
            {session
              ? replyTo
                ? null
                : (discussionTab !== 'help' || canStartHelpRequest)
                ? <form className="comment-composer" onSubmit={submitComment}>
                    <ProfileAvatar
                      avatarUrl={session.user.user_metadata?.avatar_url || session.user.user_metadata?.picture}
                      size="comment"
                    />
                    <div className="comment-composer-main">
                      <label className="comment-composer-label" htmlFor="project-comment-input">
                        {discussionTab === 'questions'
                          ? 'Ask a question'
                          : discussionTab === 'help'
                            ? 'Request help'
                            : 'Add a comment'}
                      </label>
                      <MentionTextarea
                        aria-label={discussionTab === 'questions' ? 'Ask a question' : 'Write a comment'}
                        id="project-comment-input"
                        maxLength={5000}
                        onChange={setCommentText}
                        placeholder={discussionTab === 'questions'
                          ? 'Ask a question…'
                          : discussionTab === 'help'
                            ? 'Describe what you need help with…'
                            : 'Write a comment…'}
                        required
                        rows={3}
                        value={commentText}
                      />
                      <button className="button-primary" disabled={submittingComment} type="submit">
                        {submittingComment ? 'Posting…' : 'Post'}
                      </button>
                    </div>
                  </form>
                : <p className="help-request-note">Only the program owner can create a help request. You can still reply to an existing request.</p>
              : <button className="comment-signin" onClick={() => void startDiscussionSignIn()}>Sign in</button>}
            {!discussionLoadError && !commentsLoading && threads.length > 0 && (
              <div className="comments-toolbar">
                <label htmlFor="comment-sort">Sort by:</label>
                <select
                  id="comment-sort"
                  onChange={event => setCommentSort(event.target.value)}
                  value={commentSort}
                >
                  <option value="trending">Trending</option>
                  <option value="top">Top Voted</option>
                  <option value="recent">Recent</option>
                </select>
              </div>
            )}
            {!discussionLoadError && (commentsLoading
              ? <p className="comments-status">Loading…</p>
              : threads.length === 0
                ? <p className="comments-status">No comments.</p>
                : <div className="comment-list">
                    {sortedThreads.map(comment => (
                      <CommentThread
                        key={comment.id}
                        comment={comment}
                        isModerator={isModerator}
                        currentUserId={currentUserId}
                        pendingVoteId={pendingVote}
                        deletingCommentId={deletingCommentId}
                        editingCommentId={editingCommentId}
                        editingCommentText={editingCommentText}
                        submittingEdit={submittingEdit}
                        replyToId={replyTo?.id}
                        replyText={commentText}
                        replyAvatarUrl={session?.user.user_metadata?.avatar_url || session?.user.user_metadata?.picture}
                        submittingReply={submittingComment}
                        onReply={replyToComment}
                        onReplyTextChange={setCommentText}
                        onReplySubmit={submitComment}
                        onReplyCancel={() => {
                          setReplyTo(null);
                          setCommentText('');
                        }}
                        onVote={voteOnComment}
                        onDelete={deleteComment}
                        onEdit={editComment}
                        onEditTextChange={setEditingCommentText}
                        onEditSubmit={submitCommentEdit}
                        onEditCancel={cancelCommentEdit}
                      />
                    ))}
                  </div>)}
          </div>
          </section>}
          {projectTab === 'documentation' && (
            <section className="project-tab-message">
              <h2>Documentation</h2>
              <p>No documentation has been added for this program yet.</p>
            </section>
          )}
          {projectTab === 'guidelines' && (
            <section className="project-tab-message">
              <h1>Guidelines</h1>
              <h2 id="1gc">1. General Conduct</h2>

              <h3 id="1gc-respectful">Treat other users respectfully.</h3>
              <p>__NAME__ is a place where everyone is welcome, regardless of their background. Treat everyone respectfully.</p>
              <ul>
                <li>Do <strong>not</strong> use discriminatory or offensive language.</li>
                <li>Do <strong>not</strong> attack a person because of their race, ethnicity, biological sex, gender identity, sexual orientation, religion, disability, or any other personal characteristic.</li>
              </ul>

              <h3 id="1gc-constructive">Phrase your criticism constructively.</h3>
              <p>Everyone on __NAME__ is learning. On a project, feel free to say something you like about it and offer suggestions, but do <strong>not</strong> be rude or condescending.</p>
              <ul>
                <li>For example, instead of: "There are so many things wrong with your project: ..."</li>
                <li>Try this: "Great work! [something you appreciate] I have a few suggestions though: ..."</li>
              </ul>

              <h3 id="1gc-appropriate">Keep all language appropriate for all ages.</h3>
              <p>Do <strong>not</strong> use profanity, vulgar language, or racial slurs. Censor swearing is also not allowed. This applies to all content on __NAME__, including but not limited to:</p>
              <ul>
                <li>Usernames</li>
                <li>Project titles</li>
                <li>Program content</li>
                <li>Comments</li>
                <li>Forum posts</li>
              </ul>

              <h3 id="1gc-private">Keep personal information private.</h3>
              <p>Avoid sharing or requesting:</p>
              <ul>
                <li>Real names</li>
                <li>Phone numbers</li>
                <li>Addresses</li>
                <li>Hometowns</li>
                <li>Any other details that may reveal details about you outside of __NAME__.</li>
              </ul>

              <h3 id="1gc-divisive">Stay away from divisive and inflammatory topics.</h3>
              <p>Debating politics, religion, or other inflammatory topics only serves to divide the community, disrespecting its purpose which is to provide a welcoming environment for all programmers to flourish. As such:</p>
              <ul>
                <li>Do <strong>not</strong> post projects, discussions, or any other content that may create heated debates about inflammatory topics.</li>
                <li>If you encounter an inflammatory post, do <strong>not</strong> engage with it; simply flag it and move on.</li>
              </ul>
              <p>Religious expression is allowed on __NAME__; just remember to be respectful about it.</p>

              <h2 id="2dg">2. Discussion Guidelines</h2>

              <h3 id="2dg-respectful">Keep all discussions respectful.</h3>
           
              All discussions must comply with the general conduct guidelines (see <a href="#1gc">1. General Conduct</a>).

              <h3 id="2dg-low-quality">Do not post low-quality discussions.</h3>
              <p>This includes:</p>
              <ul>
                <li>Repeated posts (spamming)</li>
                <li>Vote soliciting</li>
                <li>Rude, offensive, or inappropriate language (see <a href="#1gc-appropriate">1. General Conduct § Keep all language appropriate for all ages</a>)</li>
                <li>Irrelevant comments</li>
                <li>Follow-for-follow or follow-on-request</li>
                <li>Content that violates the AI Content guidelines (see <a href="#5ai">5. AI Content</a>)</li>
              </ul>

              <h3 id="2dg-advertising">Advertising</h3>
              <p>Advertising is only permitted where it is explicitly allowed.</p>
              <ul>
                <li>Do <strong>not</strong> post unsolicited advertisements on projects, profiles, or in forums.</li>
                <li>You may advertise on a project or profile if its creator explicitly permits it.</li>
                <li>The Show and Tell forum is specifically intended for sharing and promoting your own projects and creations.</li>
              </ul>
              <p>When making a suggestion, you may link to an example project or tutorial if it is relevant to the discussion; this does not count as unsolicited advertising. Do not use these exceptions as an excuse to spam or repeatedly promote your content.</p>

              <h2 id="3pg">3. Project Guidelines</h2>

              <h3 id="3pg-respectful">Keep all projects respectful.</h3>
              <p>All projects must comply with the general conduct guidelines (see <a href="#1gc">1. General Conduct</a>).</p>

              <h3 id="3pg-plagiarism">Do not post plagiarized content.</h3>
              <p>Plagiarism is the act of misrepresenting someone else's work as your own. This includes:</p>
              <ul>
                <li>Copying code from another project without proper attribution</li>
                <li>Copying code from a community-made tutorial in this site without proper attribution</li>
                <li>Copying code from a third-party source without proper attribution or without accordance with its license</li>
                <li>Using AI-generated content without proper attribution (see <a href="#5ai">5. AI Content</a>)</li>
              </ul>
              This site has a dedicated feature ("Spin-offs") for creating new projects based on existing ones. If you want to build on someone else's project, use the spin-off feature instead of copying their code.

              <h3 id="3pg-copyright">Do not post content that violates copyright.</h3>
              Copyright infringement is the act of using someone else's copyrighted material without permission. Copyright violation can <strong>have legal consequences</strong>. This includes:
              <ul>
                <li>Using images, music, or other media from another source without proper attribution or without accordance with its license</li>
                <li>Creating derivative works based on copyrighted material without proper attribution or without accordance with its license</li>
              </ul>

              <h2 id="4tg">4. Tutorial Guidelines</h2>
              <p>Left blank for now. It is undecided whether this site will have tutorials as a native feature.</p>

              <h2 id="5ai">5. AI Content</h2>
              <p>AI is meant to be a tool. It's not supposed to code for you. Its purpose is to help users learn, understand, troubleshoot, and improve their work, not replace the effort that goes into creating it.
              
              Things AI <strong>CAN</strong> do</p>
              <ul>
                <li>Explain code, functions, and programming concepts.</li>
                <li>Help users understand and fix errors in their code.</li>
                <li>Suggest improvements to existing code.</li>
                <li>Help brainstorm project ideas and features.</li>
                <li>Teach users new programming techniques.</li>
                <li>Help users understand unfamiliar code.</li>
                <li>Provide examples that users can learn from.</li>
                <li>Help users optimize code and improve performance.</li>
              </ul>
              Things AI <strong>SHOULDN'T</strong> do
              <ul>
                <li>Generate entire projects for users to publish as their own work.</li>
                <li>Replace the user's effort in learning and understanding code.</li>
                <li>Complete assignments or challenges without user involvement.</li>
                <li>Generate mass quantities of low-effort content.</li>
                <li>Cheat in contests where other users are working hard for what they have</li>
                <li>Cheat in contests or competitions by using AI to do work that participants are expected to complete themselves.</li>
              </ul>
            </section>
          )}
          {projectTab === 'spin-offs' && (
            <section className="project-spin-offs">
              <div className="spin-offs-intro">
                <p>If you save a spin-off of this project, you will see it here (as well as in your My Projects list).</p>
                {session && <Link className="button-secondary" to={`/profile/${session.user.id}`}>Browse My Projects</Link>}
              </div>
              <div className="spin-offs-heading">
                <h2>All Spin-offs</h2>
                <span>Recent</span>
              </div>
              {!hasSpinOffData && <p className="state-message">Loading spin-offs…</p>}
              {hasSpinOffData && spinOffData.error && (
                <p className="state-message state-error" role="alert">{spinOffData.error}</p>
              )}
              {hasSpinOffData && !spinOffData.error && spinOffData.projects.length === 0 && (
                <p className="state-message">No spin-offs yet.</p>
              )}
              {hasSpinOffData && !spinOffData.error && spinOffData.projects.length > 0 && (
                <div className="project-grid">
                  {spinOffData.projects.map(spinOff => {
                    const author = getProfile(spinOff.profiles);
                    return (
                      <article className="project-card" key={spinOff.id}>
                        <Link className="project-card-preview" to={`/project/${spinOff.id}`} aria-label={spinOff.title}>
                          {spinOff.thumbnail && <img src={spinOff.thumbnail} alt="" loading="lazy" />}
                        </Link>
                        <div className="project-card-details">
                          <h3><Link to={`/project/${spinOff.id}`}>{spinOff.title}</Link></h3>
                          <Link className="project-card-author" to={`/profile/${spinOff.author_id}`}>
                            {author?.username || 'Member'}
                          </Link>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}
          </div>
        </section>
      )}
    </main>
  );
}
