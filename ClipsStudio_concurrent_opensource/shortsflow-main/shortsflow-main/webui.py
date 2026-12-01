#!/usr/bin/env python3
"""
ShortsFlow AI Studio - Browser WebUI (Gradio)
Runs locally, in Docker, on Google Colab or on Hugging Face Spaces.

    python webui.py               # http://localhost:7860
    python webui.py --share       # public gradio.live link (Colab)
"""

import argparse
import glob
import json
import os
import re
import shutil
import subprocess
import sys

import gradio as gr

from engine import proc as _no_console
_no_console.install()                    # the runs started from the browser (and their helper programs) open no console window (Windows)

from shortsflow import web_args

try:  # checkout: the repo; pip install: the workspace folder `shortsflow` sets in SHORTSFLOW_HOME
    from engine.paths import project_root
    ROOT = project_root()
except Exception:
    ROOT = os.path.dirname(os.path.abspath(__file__))


def tolerate_missing_ffprobe():
    """Gradio's video player runs `ffprobe` to check playability whenever `ffmpeg` is on the PATH, and crashes the page if only
    ffmpeg is there (pip installs expose the bundled ffmpeg but have no ffprobe). Our clips are plain H.264 MP4, which browsers
    play, so skip that check when ffprobe is missing."""
    if shutil.which("ffprobe"):
        return False
    try:
        from gradio import processing_utils
        processing_utils.video_is_playable = lambda *args, **kwargs: True
        return True
    except Exception:
        return False


def _gradio_major():
    try:
        return int(gr.__version__.split(".")[0])
    except Exception:
        return 5


def _app_theme():
    """One calm, professional look: system fonts (nothing is fetched from the internet), slate neutrals, an orange accent, rounded cards."""
    return gr.themes.Soft(primary_hue="orange", secondary_hue="orange", neutral_hue="slate",
                          font=("system-ui", "Segoe UI", "Helvetica Neue", "Arial", "sans-serif"),
                          radius_size=gr.themes.sizes.radius_lg, spacing_size=gr.themes.sizes.spacing_md).set(
        block_label_background_fill="transparent", block_label_text_color="*body_text_color", block_title_text_color="*body_text_color",     # plain labels, not coloured chips
        block_label_border_width="0px", block_label_shadow="none", block_label_text_weight="600",
        block_label_background_fill_dark="transparent", block_label_text_color_dark="*body_text_color", block_label_border_width_dark="0px")


def _blocks_theme():
    """Gradio 5 takes the theme in gr.Blocks(); Gradio 6 moved it to launch()."""
    return {} if _gradio_major() >= 6 else {"theme": _app_theme()}


def _favicon():
    """The logo as the browser tab icon, when the file is there (a checkout; a pip install may not ship assets)."""
    path = os.path.join(ROOT, "assets", "branding", "logo-64.png")
    return {"favicon_path": path} if os.path.isfile(path) else {}


def _launch_theme():
    return {"theme": _app_theme()} if _gradio_major() >= 6 else {}


def _pipeline_cmd():
    """Command prefix that runs the pipeline: main.py in a checkout, `python -m shortsflow` in a pip install."""
    if os.path.exists(os.path.join(ROOT, "main.py")):
        return [sys.executable, "main.py"]
    return [sys.executable, "-m", "shortsflow"]

GENERATE_MODES = [
    "AUTO", "FACTS", "STORY", "EXPLAINER", "WYR", "TOP_5", "CHAT_STORY", "HORROR",
    "TRUE_CRIME", "REDDIT", "TRIVIA", "QUOTE", "RIDDLE", "EMOJI_GUESS", "ODD_ONE_OUT",
    "NEWS", "BIBLE", "ARTICLE", "UGC", "FUNNY_EXPLAINER",
]
CAPTION_STYLES = ["HORMOZI", "GLOW_BOX", "BOUNCE", "MINIMAL", "KARAOKE", "NEON", "BAR", "MARKER", "SOFT", "WORDCUT", "NEGATIVE", "HANDWRITTEN", "SIMPLE", "TYPEWRITER", "AUTO", "RANDOM"]
VIBES = ["suspense", "spooky", "cinematic", "upbeat", "sarcastic", "funny"]
ASPECTS = ["9:16", "16:9", "1:1", "4:5"]
LLM_PROVIDERS = ["auto", "gemini", "ollama", "openai", "anthropic", "deepseek", "groq", "openrouter"]


def _snapshot_videos():
    """All rendered .mp4 files main.py may write (project root and sessions/)."""
    patterns = [os.path.join(ROOT, "*.mp4"), os.path.join(ROOT, "sessions*", "**", "*.mp4")]
    files = {}
    for pattern in patterns:
        for path in glob.glob(pattern, recursive=True):
            if "TEMP_MPY" in path or "temp_segments" in path or os.path.basename(path).startswith(("preview_", "scene_clip_", "temp_", "seg_")):
                continue
            files[path] = os.path.getmtime(path)
    return files


_JOBS = []          # pipeline processes started by this app, so the Stop button can end them
_STOPPED = set()    # process ids that were stopped on purpose (reported as "stopped", not as a failure)


def _kill_tree(proc):
    """End a pipeline process AND everything it started (FFmpeg, Node, the browser the animated captions use)."""
    try:
        if os.name == "nt":
            subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], capture_output=True)   # only this process tree
        else:
            import signal
            os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
    except Exception:
        try:
            proc.kill()
        except Exception:
            pass


def stop_jobs():
    """Stop button: end every pipeline this app started. Whatever was already finished stays on disk."""
    running = [p for p in list(_JOBS) if p.poll() is None]
    for p in running:
        _STOPPED.add(p.pid)
        _kill_tree(p)
    if not running:
        return "Nothing is running right now."
    return ("⏹ Stopped. Whatever was already finished is kept: open “Earlier runs” → “Continue one that stopped” on the Start here tab "
            "to carry on from there.")


def _run(cmd):
    """Run main.py, streaming its log; yields (log, videos) and finally the new videos."""
    before = _snapshot_videos()
    log = f"$ {' '.join(cmd)}\n\n"
    yield log, []

    env = dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONUNBUFFERED="1")
    proc = subprocess.Popen(
        cmd, cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
        text=True, encoding="utf-8", errors="replace", env=env,
        **({"start_new_session": True} if os.name != "nt" else {}),
    )
    _JOBS.append(proc)
    try:
        for line in proc.stdout:
            log += line
            yield log[-20000:], []
        proc.wait()
    finally:
        if proc in _JOBS:
            _JOBS.remove(proc)

    after = _snapshot_videos()
    new = sorted(
        (p for p, m in after.items() if p not in before or m > before[p]),
        key=lambda p: after[p],
    )
    if proc.pid in _STOPPED:
        status = "⏹ Stopped"
    else:
        status = "✅ Done" if proc.returncode == 0 else f"❌ main.py exited with code {proc.returncode}"
    log += f"\n{status} - {len(new)} video(s) rendered.\n"
    yield log[-20000:], new


def _common_args(caption_style, aspect_ratio, use_remotion, llm_provider, tts_provider):
    args = ["--caption_style", caption_style, "--aspect_ratio", aspect_ratio,
            "--llm_provider", llm_provider, "--tts_provider", tts_provider, "--skip-upload"]
    if use_remotion:
        args.append("--use_remotion")
    return args


def _length(value, default=30):
    """Length of each short in seconds, kept between 10 and 60 (shorts are never longer than a minute)."""
    try:
        return max(10, min(60, int(float(value))))
    except (TypeError, ValueError):
        return default


def _minutes(value):
    """Highlights video length in whole minutes, at least 1 (the box can be left empty)."""
    try:
        return max(1, int(float(value)))
    except (TypeError, ValueError):
        return 4


def _count(value):
    """How many shorts: a whole number, at least 1 (the box can be left empty)."""
    try:
        return max(1, int(value))
    except (TypeError, ValueError):
        return 3


def kind_choices_with_none():
    from shortsflow.ui import kinds
    return [("No preset: my own settings", "")] + kinds.kind_choices()


def apply_kind(kind):
    """The values for (auto-edit style, game checkbox, picture, template, caption style, note) of a video kind; no change when empty."""
    from shortsflow.ui import kinds
    if not kind:
        return [gr.update()] * 5 + [""]
    k = kinds.settings_for(kind)
    return k["edit"], k["game"], k["framing"], k["template"], k["captions"], "✔ " + kinds.describe(kind)


def template_controls(prefix_info="", with_shape=True, text_labels=None):
    """The look controls, shared by every flow (see shortsflow/ui/blocks.py). Returns the components in the order `clip_video` /
    `quick_clip` take them after their other options."""
    from shortsflow.ui.blocks import look_block
    return look_block(gr, web_args, prefix_info, with_shape, text_labels=text_labels)


def clip_video(url, upload, clip_count, target_duration, layout, smart_crop, tighten, broll, srt,
               caption_style, aspect_ratio, use_remotion, llm_provider, tts_provider,
               clean_audio=False, hook_overlay=False, caption_emoji=False, filler_video=None, auto_zoom=False, cold_open=False,
               spoken="en", auto_edit="none", edit_strength="medium", stat_pops=False,
               game=False, game_mix="0.5", caption_position="default", caption_size="default", game_framing="auto",
               visual_template="none", intro_animation="none", outro_animation="none",
               tpl_speaker="", tpl_role="", tpl_show="", tpl_handle="", tpl_headline="", tpl_cta=""):
    source = upload or (url or "").strip()
    refuse_pc_path(source, upload)
    if not source:
        raise gr.Error("Paste a YouTube link or upload a video file.")
    cmd = [*_pipeline_cmd(), "--source_video", source, "--extract_mode", "shorts",
           "--clip_count", str(_count(clip_count)), "--target_duration", str(int(target_duration)),
           "--layout", layout]
    for flag, on in (("--smart_crop", smart_crop), ("--tighten", tighten), ("--broll", broll), ("--srt", srt)):
        if on:
            cmd.append(flag)
    cmd += _common_args(caption_style, aspect_ratio, use_remotion, llm_provider, tts_provider)
    cmd += web_args.extras_args(clean_audio, hook_overlay, caption_emoji, use_remotion, auto_zoom=auto_zoom, cold_open=cold_open, stat_pops=stat_pops)
    cmd += web_args.filler_args(layout, filler_video)
    if spoken and spoken != "en":
        cmd += ["--language", spoken]            # the command line assumes English unless told otherwise
    cmd += web_args.edit_args(auto_edit, edit_strength)
    if use_remotion:
        cmd += web_args.caption_look_args(caption_position, caption_size)
    cmd += web_args.game_args(game, game_mix, game_framing)
    cmd += web_args.template_args(visual_template, intro_animation, outro_animation, tpl_speaker, tpl_role, tpl_show, tpl_handle, tpl_headline, tpl_cta)
    yield from with_auto_publish(_run(cmd))


def dub_video(upload, url, target_lang, spoken="auto", burn_captions=False, tts_provider="auto", voice="auto", original="music", resume=None, tone="faithful", delivery="neutral", llm_provider="auto", caption_size="default", caption_position="bottom", speakers="off"):
    """Dub tab: translate a video's speech and re-voice it. Yields (status, log, video, srt)."""
    import time
    from shortsflow import onboarding
    if resume:                                            # continue a dub that crashed or was stopped: same folder, saved translation and voices
        found = web_args.read_dub_session(resume)
        if not found:
            raise gr.Error("That earlier dub cannot be continued (its saved translation or video is missing). Start it again.")
        source, target_lang, _lines = found
        session = resume
    else:
        source = upload or (url or "").strip()
        refuse_pc_path(source, upload)
        if not source:
            raise gr.Error("Paste a video link or upload a video file first.")
        if not target_lang:
            raise gr.Error("Choose the language to dub into.")
        session = os.path.join(ROOT, "sessions", time.strftime("dub_%Y%m%d_%H%M%S"))
    os.makedirs(session, exist_ok=True)
    cmd = [*_pipeline_cmd(), *web_args.dub_args(source, target_lang, spoken, burn_captions, session, tts_provider, voice, original, tone, delivery, llm_provider, caption_size, caption_position, speakers)]
    progress, seen = onboarding.Progress(steps=onboarding.DUB_STEPS), 0
    status = progress.message
    yield status, "", None, None
    log = ""
    for log, _videos in _run(cmd):
        lines = log.splitlines()
        for line in lines[seen:]:
            status = progress.feed(line)
        seen = len(lines)
        yield progress.display(), log, None, None
    video, srt = web_args.find_dub_outputs(session)
    if video:
        name = {code: n for n, code in web_args.dub_languages()}.get(target_lang, target_lang)
        yield f"✅ Done! Your video dubbed into {name} is ready below.", log, video, srt
        return
    reason = next((ln.split("]", 1)[1].strip() for ln in reversed(log.splitlines()) if ln.startswith("[Error]")), "")
    yield "❌ No dubbed video was made." + (f" {reason}" if reason else " Open 'Technical details' for the reason."), log, None, None


def voice_server_status():
    from engine import voice_server
    return voice_server.status()[2]


def voice_server_install():
    """Voice-over card: install the local voice server (long: downloads about 5.5 GB). Yields (status, log)."""
    from engine import voice_server
    if voice_server.installed():
        yield voice_server.status()[2], ""
        return
    yield "Installing the voice server (about 5.5 GB; this takes a while, keep this page open)...", ""
    log = ""
    for log, _videos in _run([sys.executable, "-m", "engine.voice_server", "install"]):
        yield "Installing the voice server (about 5.5 GB; this takes a while, keep this page open)...", log
    ok = voice_server.installed()
    reason = next((ln.split("]", 1)[1].strip() for ln in reversed(log.splitlines()) if ln.startswith("[Error]")), "")
    yield ("✅ Installed. Make a voice-over: the server starts by itself." if ok else "❌ The install did not finish." + (f" {reason}" if reason else " See the log.")), log


def voice_server_toggle(action):
    from engine import voice_server
    try:
        if action == "start":
            voice_server.start()
        else:
            voice_server.stop()
    except RuntimeError as e:
        return str(e)
    return voice_server.status()[2]


def voiceover_make(script, sample, tone="neutral", language="en"):
    """Voice-over tab: a script read in a clone of the voice in `sample`. Yields (status, log, audio)."""
    import time
    if not (script or "").strip():
        raise gr.Error("Type or paste the script to read first.")
    if not sample:
        raise gr.Error("Add a recording of your voice first (upload one or record it): a clean 10-30 seconds of one speaker.")
    session = os.path.join(ROOT, "sessions", time.strftime("voiceover_%Y%m%d_%H%M%S"))
    os.makedirs(session, exist_ok=True)
    script_file = os.path.join(session, "script.txt")
    with open(script_file, "w", encoding="utf-8") as f:
        f.write(script)
    cmd = [*_pipeline_cmd(), *web_args.voiceover_args(script_file, sample, tone, "mp3", session, language=language)]
    yield "Reading your script in your voice...", "", None
    log = ""
    for log, _videos in _run(cmd):
        yield "Reading your script in your voice...", log, None
    audio = os.path.join(session, "voiceover.mp3")
    if os.path.exists(audio):
        yield "✅ Done! Your voice-over is ready below.", log, audio
        return
    reason = next((ln.split("]", 1)[1].strip() for ln in reversed(log.splitlines()) if ln.startswith("[Error]")), "")
    yield "❌ No voice-over was made." + (f" {reason}" if reason else " Open 'Technical details' for the reason."), log, None


def trip_recap(files, name, stops, note, hook, length, style, music, reuse="", drive="", look=False, both=False, name_places=True, enhance=False, kind="trip", keep_sound=False,
               grade="default", edit="none", edit_strength="medium", clean_sound=False, sample="auto", transitions="auto", subject_look="auto", subject_color="auto", subject_max=2, lines="", open_result=False, llm_provider="auto", steps="", font="default",
               visual_template="none", intro_animation="none", outro_animation="none",
               tpl_speaker="", tpl_role="", tpl_show="", tpl_handle="", tpl_headline="", tpl_cta="", paths="", like="", review_first=False):
    """Recap tab (trip, wedding, event, family): several videos in filming order -> one recap with a hook, title cards and an itinerary."""
    import time
    from shortsflow import reuse as _reuse
    if reuse and not files:
        files = [v for v in _reuse.trip_videos_of(reuse) if os.path.exists(v)]      # the earlier recap's videos
    if not files and (paths or "").strip() and web_args.remote_access():
        raise gr.Error(PC_PATH_MESSAGE)
    if not files and (paths or "").strip():                 # videos already on this PC: used where they are, nothing is copied
        files = web_args.local_paths(paths)
        if not files:
            raise gr.Error("None of those folders or files exist. Paste the full path of each folder or file, one per line.")
    if not files:
        raise gr.Error("Add your trip videos first (in the order you filmed them).")
    session = os.path.join(ROOT, "sessions", time.strftime("trip_%Y%m%d_%H%M%S"))
    os.makedirs(session, exist_ok=True)
    steps_file = None
    if (steps or "").strip():                       # a step-by-step video: the text box is the steps file
        steps_file = os.path.join(session, "steps.txt")
        with open(steps_file, "w", encoding="utf-8") as f:
            f.write(steps)
    cmd = [*_pipeline_cmd(), *web_args.trip_args(files, session, name, stops, note, hook, length, style, music, look=look, both=both, name_places=name_places, enhance=enhance, kind=kind, keep_sound=keep_sound,
                                                            grade=grade, edit=edit, edit_strength=edit_strength, clean_sound=clean_sound, sample=sample, transitions=transitions, subject_look=subject_look, subject_color=subject_color, subject_max=subject_max, lines=lines, open_result=open_result, llm_provider=llm_provider, steps_file=steps_file, font=font),
           *web_args.template_args(visual_template, intro_animation, outro_animation, tpl_speaker, tpl_role, web_args.recap_template_show(tpl_show, name), tpl_handle, tpl_headline, tpl_cta)]
    if review_first:
        cmd += ["--recap_plan_only"]                         # pick the shots and stop: they are shown for review before anything is rendered
    if (like or "").strip():
        if web_args.remote_access() and not web_args.is_web_link(like):
            raise gr.Error(PC_PATH_MESSAGE)
        cmd += ["--recap_like", like.strip().strip('"')]      # pace, shape, text layout, font and length read from the reference
    if reuse:
        copied = _reuse.seed_session(os.path.dirname(reuse), session, kind="trip")
        if copied:
            print(f"[Log] Reusing {len(copied)} saved result(s) from the earlier recap (picture descriptions, place names).")
    save_command(session, cmd)
    yield "Working on your recap...", "", None, None
    log = ""
    for log, _videos in _run(cmd):
        last = next((ln.split("]", 1)[1].strip() for ln in reversed(log.splitlines()) if ln.startswith("[Log]")), "")
        yield f"Working... {last}"[:200], log, None, None
    if review_first:
        from engine.trip_recap import read_recap_plan
        if read_recap_plan(session):
            yield "📝 The shots are picked. Nothing is rendered yet: check them in the **Review the shots** section below, then press **Render these shots**.", log, None, None
        else:
            reason = next((ln.split("]", 1)[1].strip() for ln in reversed(log.splitlines()) if ln.startswith("[Error]")), "")
            yield "❌ No shots were picked." + (f" {reason}" if reason else " Open 'Technical details' for the reason."), log, None, None
        return
    video, md = web_args.find_trip_outputs(session)
    if video:
        videos = web_args.find_trip_videos(session)
        downloads = ([md] if md else []) + (videos if len(videos) > 1 else [])          # the itinerary, and both versions when there are two
        done = "✅ Done! Your trip recap is ready below." + (" Both versions are in the download box." if len(videos) > 1 else "")
        yield done, log, video, downloads
        if (drive or "").strip():
            yield done + "\n\n☁️ Uploading to Google Drive...", log, video, downloads
            yield done + "\n\n" + drive_upload_message(videos, drive), log, video, downloads
        return
    reason = next((ln.split("]", 1)[1].strip() for ln in reversed(log.splitlines()) if ln.startswith("[Error]")), "")
    yield "❌ No recap was made." + (f" {reason}" if reason else " Open 'Technical details' for the reason."), log, None, None


def latest_recap_plan(root):
    """The newest Recap session with a reviewable plan that was not rendered yet: {"session", "title", "aspect", "framing", "days"} or None.
    Each shot gets small previews (the picked one and the alternatives) in the shape of the final recap."""
    import time
    from engine.plan import make_preview
    from engine.trip_recap import read_recap_plan
    for d in sorted((p for p in glob.glob(os.path.join(root, "sessions", "trip_*")) if os.path.isdir(p)), reverse=True)[:1]:
        plan = read_recap_plan(d)
        path = os.path.join(d, "recap_plan.json")
        if not plan or time.time() - os.path.getmtime(path) > 24 * 3600 or os.path.isfile(os.path.join(d, "recap.mp4")) \
                or os.path.isfile(os.path.join(d, "recap_plan_done")) or any(n.startswith("recap") and n.endswith(".mp4") for n in os.listdir(d)):
            return None
        cmd = [str(x) for x in ((_read_command(d) or {}).get("cmd") or [])]
        aspect = cmd[cmd.index("--recap_aspect") + 1] if "--recap_aspect" in cmd and cmd.index("--recap_aspect") + 1 < len(cmd) else "9:16"
        layout = plan.get("layout") or (cmd[cmd.index("--layout") + 1] if "--layout" in cmd and cmd.index("--layout") + 1 < len(cmd) else "auto")
        framing = "crop" if layout == "crop" else "fit"          # what the render will do (a reference may have switched it to crop)

        def preview(shot, tag):
            out = os.path.join(d, "previews", f"{tag}_{int(shot['start'])}_{int(shot['end'])}_{framing}.mp4")
            return out if os.path.isfile(out) else make_preview(shot["file"], shot["start"], shot["end"], out, framing=framing, aspect=aspect)
        for row in plan["days"]:
            for i, m in enumerate(row["moments"], 1):
                m["preview"] = preview(m, f"d{row['day']}m{i}")
            for i, a in enumerate(row["alternatives"], 1):
                a["preview"] = preview(a, f"d{row['day']}a{i}")
        return {"session": d, "title": plan.get("title") or "", "aspect": aspect, "framing": framing, "days": plan["days"]}
    return None


def load_recap_plan():
    return latest_recap_plan(ROOT)


def render_recap_plan(session, *values):
    """Render the reviewed shots. values: for every shot in plan order: keep flag, choice (current or alternative number), start, end."""
    from engine.trip_recap import read_recap_plan
    plan = read_recap_plan(session)
    if not plan:
        raise gr.Error("That plan could not be read.")
    shots = [(row["day"], m) for row in plan["days"] for m in row["moments"]]
    if len(values) != 4 * len(shots):
        raise gr.Error("The review is out of date. Start the recap again.")
    keeps, choices, starts, ends = (values[k * len(shots):(k + 1) * len(shots)] for k in range(4))
    by_day = {row["day"]: [] for row in plan["days"]}
    alts = {row["day"]: row["alternatives"] for row in plan["days"]}
    for (day, m), keep, choice, a, b in zip(shots, keeps, choices, starts, ends):
        if not keep:
            continue
        if choice and str(choice).isdigit() and 1 <= int(choice) <= len(alts[day]):
            alt = alts[day][int(choice) - 1]
            by_day[day].append({"file": alt["file"], "start": alt["start"], "end": alt["end"]})
        else:
            if a is None or b is None or float(b) - float(a) < 0.5:
                raise gr.Error(f"Day {day}: the end must be at least half a second after the start.")
            by_day[day].append({"file": m["file"], "start": float(a), "end": float(b)})
    empty = [d for d, rows in by_day.items() if not rows]
    if empty:
        raise gr.Error(f"Day {empty[0]} has no shot left. Keep at least one shot for every day.")
    chosen = os.path.join(session, "recap_moments.json")
    with open(chosen, "w", encoding="utf-8") as f:
        json.dump({"days": [by_day[row["day"]] for row in plan["days"]]}, f)
    with open(os.path.join(session, "command.json"), encoding="utf-8") as f:
        cmd = list(json.load(f)["cmd"])
    while "--recap_plan_only" in cmd:
        cmd.remove("--recap_plan_only")
    while "--recap_moments" in cmd:
        i = cmd.index("--recap_moments")
        del cmd[i:i + 2]
    cmd += ["--recap_moments", chosen]
    save_command(session, cmd)
    yield "Rendering the shots you chose...", "", None, None
    log = ""
    for log, _videos in _run(cmd):
        last = next((ln.split("]", 1)[1].strip() for ln in reversed(log.splitlines()) if ln.startswith("[Log]")), "")
        yield f"Working... {last}"[:200], log, None, None
    video, md = web_args.find_trip_outputs(session)
    if video:
        yield "✅ Done! Your trip recap is ready below.", log, video, ([md] if md else None)
        return
    reason = next((ln.split("]", 1)[1].strip() for ln in reversed(log.splitlines()) if ln.startswith("[Error]")), "")
    yield "❌ No recap was made." + (f" {reason}" if reason else " Open 'Technical details' for the reason."), log, None, None


def render_recap_plan_handler(session):
    """A generator function, like render_plan_handler (Gradio streams progress only from a real generator function)."""
    def run(*values):
        for status, log, video, md in render_recap_plan(session, *values):
            yield status, log, video, md, status            # the status is also shown next to the Render button (the page header is far above)
    return run


def dismiss_recap_plan_handler(session):
    def run():
        try:
            open(os.path.join(session, "recap_plan_done"), "w").close()      # a marker, nothing is deleted
        except OSError:
            pass
        return None
    return run


def recap_preview_handler(session, shot, tag, framing, aspect):
    def run(start, end):
        from engine.plan import make_preview
        path = make_preview(shot["file"], start, end, os.path.join(session, "previews", f"{tag}_{int(float(start or 0))}_{int(float(end or 0))}_{framing}_edit.mp4"),
                            framing=framing, aspect=aspect)
        if not path:
            raise gr.Error("Could not make a preview for those times.")
        return path
    return run


def recap_kind_changed(kind):
    """Relabel the Recap form for the chosen kind; the place lookup only exists for trips, and the original sound defaults on for events."""
    name_label, parts_label, note_label = web_args.recap_kind_labels(kind)
    trip = kind in (None, "", "trip")
    return (gr.update(label=name_label), gr.update(label=parts_label), gr.update(label=note_label),
            gr.update(visible=trip, value=trip), gr.update(value=not trip))


def rate_clip(card, liked):
    """Thumbs up / down on a review card: saved locally; the picker learns which clip length you tend to like (engine/feedback.py)."""
    from engine import feedback
    n = feedback.record(card.get("title"), card.get("duration") or 0, card.get("score"), liked)
    if not n:
        return "Could not save the rating on this computer."
    return ("Thanks! " if liked else "Noted. ") + feedback.summary()


def photo_reel(files, reel_type, name="", texts="", music=None, duration=24, folder=""):
    """Photo reel tab: photos in, a typed reel out. Yields (status, log, video)."""
    import time
    from shortsflow import onboarding
    from engine.photo_reel_types import PHOTO_EXTS
    photos = [f for f in (files or []) if str(getattr(f, "name", f)).lower().endswith(PHOTO_EXTS)]
    session = os.path.join(ROOT, "sessions", time.strftime("reel_%Y%m%d_%H%M%S"))
    if not photos and (folder or "").strip() and web_args.remote_access():
        raise gr.Error(PC_PATH_MESSAGE)
    local = web_args.local_photo_folder(folder, PHOTO_EXTS) if not photos else None       # a folder already on this PC: used where it is
    if not photos and (folder or "").strip() and not local:
        raise gr.Error("That folder does not exist or has fewer than 3 photos (JPG, PNG or WebP).")
    if not local and len(photos) < 3:
        raise gr.Error("Add at least 3 photos (JPG, PNG or WebP), or paste a folder path.")
    folder = local or web_args.stage_photos(photos, os.path.join(session, "photos"))
    cmd = [*_pipeline_cmd(), *web_args.photo_reel_args(folder, reel_type, name, texts, music, duration, session)]
    progress, seen = onboarding.Progress(start="📸 Looking at your photos...", steps=onboarding.PHOTO_STEPS), 0
    status = progress.message
    yield status, "", None
    log = ""
    for log, _videos in _run(cmd):
        lines = log.splitlines()
        for line in lines[seen:]:
            status = progress.feed(line)
        seen = len(lines)
        yield progress.display(), log, None
    video = web_args.find_photo_reel(session)
    if video:
        yield "✅ Done! Your reel is ready below.", log, video
        return
    reason = next((ln.split("]", 1)[1].strip() for ln in reversed(log.splitlines()) if ln.startswith("[Error]")), "")
    yield "❌ No reel was made." + (f" {reason}" if reason else " Open 'Technical details' for the reason."), log, None


def case_plan(topic, sources, template):
    """Case explainer tab, review step: write only the script, so it can be read and edited before anything is spoken or rendered.
    Yields (status, log, script text, session folder)."""
    import time
    from engine import case_study
    session = os.path.join(ROOT, "sessions", time.strftime("case_%Y%m%d_%H%M%S"))
    try:
        args = web_args.case_args(topic, sources, template, session_dir=session, plan_only=True)
    except ValueError as e:
        raise gr.Error(str(e))
    yield "📝 Reading the sources and writing the script...", "", "", ""
    log = ""
    for log, _videos in _run([*_pipeline_cmd(), *args]):
        yield "📝 Reading the sources and writing the script...", log, "", ""
    try:
        with open(os.path.join(session, "script.json"), encoding="utf-8") as f:
            script = json.load(f)
    except (OSError, ValueError):
        reason = next((ln.split("]", 1)[1].strip() for ln in reversed(log.splitlines()) if ln.startswith("[Error]")), "")
        yield "❌ No script was written." + (f" {reason}" if reason else " Open 'Technical details' for the reason."), log, "", ""
        return
    note = "" if script.get("verified") else " It is UNVERIFIED: no source was given."
    yield ("✅ The script is ready. Read it, change what you want (any text, the labels, the stock-footage words, or delete a whole section), "
           "then press **Render this script**." + note), log, case_study.script_to_text(script), session


def case_render_script(script_text, session, theme_label, formats, no_manim, background_label, background_file, draft, avatar="off", transition="number", narrator="standard"):
    """Case explainer tab, review step: save the edited script and render it (the narration is made from the edited text)."""
    from engine import case_study
    if not session or not os.path.isfile(os.path.join(session, "script.json")):
        raise gr.Error("Write the script first.")
    with open(os.path.join(session, "script.json"), encoding="utf-8") as f:
        base = json.load(f)
    try:
        script = case_study.script_from_text(script_text, base)
    except ValueError as e:
        raise gr.Error(str(e))
    original = os.path.join(session, "script_original.json")
    if not os.path.exists(original):
        with open(original, "w", encoding="utf-8") as f:
            json.dump(base, f, indent=1, ensure_ascii=False)
    with open(os.path.join(session, "script.json"), "w", encoding="utf-8") as f:
        json.dump(script, f, indent=1, ensure_ascii=False)
    yield from case_video("", "", "case", theme_label, formats, no_manim, background_label, background_file, "", draft, resume_path=session, avatar=avatar,
                          transition=transition, narrator=narrator)


def case_video(topic, sources, template, theme_label, formats, no_manim, background_label, background_file, resume_label="", draft=False, layouts="auto",
               resume_path=None, avatar="off", transition="number", narrator="standard", voice_sample=None):
    """Case explainer tab: a topic and sources in, a sectioned explainer video out. Yields (status, log, videos)."""
    import time
    old = resume_path or dict(web_args.list_case_sessions(ROOT, limit=50)).get(resume_label or "")
    session = old or os.path.join(ROOT, "sessions", time.strftime("case_%Y%m%d_%H%M%S"))
    theme = next((k for k, v in web_args.CASE_THEME_LABELS.items() if v == theme_label), "dark")
    try:
        background = web_args.CASE_BACKGROUNDS.get(background_label, "footage")
        if background == "file" and not background_file:
            raise ValueError("Add an image or video file, or choose another background.")
        args = web_args.case_args(topic, sources, template, theme, formats, no_manim, False, session, background, background_file,
                                  resume=old, draft=bool(draft), layouts=layouts, avatar=avatar, transition=transition, narrator=narrator,
                                  voice_sample=voice_sample)
    except ValueError as e:
        raise gr.Error(str(e))
    cmd = [*_pipeline_cmd(), *args]
    status = "📝 Reading the sources and writing the script..."
    yield status, "", None
    log, seen = "", 0
    for log, _videos in with_auto_publish(_run(cmd)):
        lines = log.splitlines()
        for line in lines[seen:]:
            if line.startswith("[Log] Script:"):
                status = "🎙️ " + line.split("]", 1)[1].strip() + " Making the voice, the scenes and the animation..."
            elif "SUCCESS!" in line:
                status = "🎬 " + line.split("]", 1)[1].strip().split(":")[0] + " is ready. " + ("Rendering the next shape..." if "16:9" in line and "9:16" in (formats or []) else "")
        seen = len(lines)
        yield status, log, None
    videos = web_args.find_case_videos(session, draft=bool(draft))
    if videos:
        yield f"✅ Done! {len(videos)} video{'s' if len(videos) != 1 else ''} ready below (also in {session})." + (" Auto-publish ran: see the log." if "[Publish]" in log else ""), log, videos
        return
    reason = next((ln.split("]", 1)[1].strip() for ln in reversed(log.splitlines()) if ln.startswith("[Error]")), "")
    yield "❌ No video was made." + (f" {reason}" if reason else " Open 'Technical details' for the reason."), log, None


def generate_short(mode, category, prompt, script, vibe, voice, caption_style, aspect_ratio,
                   use_remotion, llm_provider, tts_provider):
    cmd = [*_pipeline_cmd(), "--mode", mode, "--vibe", vibe]
    for flag, value in (("--category", category), ("--prompt", prompt), ("--script", script), ("--voice", voice)):
        if value and value.strip():
            cmd += [flag, value.strip()]
    cmd += _common_args(caption_style, aspect_ratio, use_remotion, llm_provider, tts_provider)
    yield from _run(cmd)


def setup_status():
    """Markdown checklist of what is ready on this machine (same checks as `shortsflow doctor`)."""
    from shortsflow import onboarding, workspace
    try:
        return onboarding.checklist_markdown(workspace.doctor(ROOT))
    except Exception as e:  # never break the page over a diagnostics problem
        return f"Could not check the setup automatically ({e})."


def save_llm_key(provider, key):
    """Save the key typed in the 'AI-written titles' box under the right name in .env."""
    from shortsflow import onboarding
    name = web_args.llm_key_env_name(provider)
    if not name:
        return "⚠️ Choose a provider first."
    label = web_args.LLM_KEY_PROVIDERS[provider][0]
    if onboarding.save_env_key(os.path.join(ROOT, ".env"), name, key):
        return f"✅ Saved. AI titles and descriptions can use your {label} key from the next run."
    return "⚠️ That does not look like a key. Copy it again from the provider's page (no spaces)."


def save_groq_key(key):
    return save_llm_key("groq", key)


# --- Settings: keys and uploads (shortsflow/settings.py holds the logic; these only connect it to the page) ---
ENV_PATH = os.path.join(ROOT, ".env")
REMOTE_KEYS_MESSAGE = "⚠️ Keys can only be changed on the PC that runs the app: this app is open to other devices, so the key box is switched off."


def _remote():
    return bool(os.environ.get("SHORTSFLOW_REMOTE"))


def settings_keys_view():
    """(table markdown, dropdown update) for the key list."""
    from shortsflow import settings
    rows = settings.key_rows(ENV_PATH)
    return settings.rows_markdown(rows), gr.update(choices=settings.choices(rows))


def settings_save_key(name, value):
    """Save a key typed in the password box. Returns (message, table, dropdown, cleared box)."""
    from shortsflow import settings
    if _remote():
        return (REMOTE_KEYS_MESSAGE, *settings_keys_view(), "")
    ok, message = settings.set_key(ENV_PATH, name, value)
    return (("✅ " if ok else "⚠️ ") + message, *settings_keys_view(), "" if ok else value)


def settings_remove_key(name):
    from shortsflow import settings
    if _remote():
        return (REMOTE_KEYS_MESSAGE, *settings_keys_view())
    ok, message = settings.remove_key(ENV_PATH, name)
    return (("✅ " if ok else "⚠️ ") + message, *settings_keys_view())


def settings_save_uploads(auto, platforms, privacy="private", account="1"):
    """Save which platforms to publish to, how public a direct YouTube upload is, and whether finished runs are published by themselves."""
    from shortsflow import settings
    platforms = list(platforms or [])
    needs_upload_post = any(p != settings.DIRECT for p in platforms)
    ready, why = settings.publish_ready(ENV_PATH) if needs_upload_post else (True, "")
    if settings.DIRECT in platforms and not settings.youtube_status(ROOT, account)["connected"]:
        ready, why = False, "connect YouTube below first (the client file, then Connect YouTube)."
    prefs = settings.save_prefs(ROOT, bool(auto) and ready, platforms, youtube_privacy=privacy, youtube_account=account)
    if auto and not ready:
        return "⚠️ Saved, but automatic publishing stays off: " + why
    if prefs["auto_publish"] and not prefs["platforms"]:
        settings.save_prefs(ROOT, False, [])
        return "⚠️ Choose at least one platform for automatic publishing."
    if prefs["auto_publish"]:
        return f"✅ Saved. Every finished case video and set of clips will be published to {', '.join(prefs['platforms'])} when its run ends."
    return "✅ Saved. Nothing is published by itself; use the Publish box below."


def youtube_view(account):
    from shortsflow import settings
    return settings.youtube_status_markdown(ROOT, account)


def youtube_save_file(account, path):
    """Store the Google client file chosen in the upload box. Returns (message, status)."""
    from shortsflow import settings
    if _remote():
        return REMOTE_KEYS_MESSAGE, youtube_view(account)
    if not path:
        return "⚠️ Choose the client file first (the JSON you downloaded from Google Cloud Console).", youtube_view(account)
    try:
        with open(path, "rb") as f:
            raw = f.read(200_000)
    except OSError:
        return "⚠️ That file could not be read.", youtube_view(account)
    ok, message = settings.save_client_secrets(ROOT, account, raw)
    return ("✅ " if ok else "⚠️ ") + message, youtube_view(account)


def youtube_connect(account):
    """Open the Google sign-in in the browser of this PC and save the result. Blocks until the sign-in is done or times out."""
    from shortsflow import settings
    if _remote():
        return REMOTE_KEYS_MESSAGE, youtube_view(account)
    ok, message = settings.connect_youtube(ROOT, account)
    return ("✅ " if ok else "⚠️ ") + message, youtube_view(account)


def youtube_disconnect(account):
    from shortsflow import settings
    if _remote():
        return REMOTE_KEYS_MESSAGE, youtube_view(account)
    ok, message = settings.disconnect_youtube(ROOT, account)
    return ("✅ " if ok else "⚠️ ") + message, youtube_view(account)


def platform_choices():
    """[(label, value)] for a Publish to box: the Upload-Post platforms say so, the direct route is the person's own channel."""
    from engine.publish import PLATFORMS
    from shortsflow import settings
    return [(f"{p} (via Upload-Post)", p) for p in PLATFORMS] + [("YouTube direct (your own channel)", settings.DIRECT)]


SHAPE_LABELS = {"All formats": "all", "Tall 9:16": "tall", "Wide 16:9": "wide", "Square": "square"}


def publisher_choices(shape_label="All formats"):
    """The video dropdown: every finished video of the chosen format, newest first."""
    from shortsflow import settings
    videos = settings.list_videos(ROOT, shape=SHAPE_LABELS.get(shape_label, "all"))
    return gr.update(choices=[(v["label"], v["path"]) for v in videos], value=(videos[0]["path"] if videos else None))


def publisher_pick(path):
    """What a chosen video fills in: the player, and a title, description and tags to start from."""
    from shortsflow import settings
    if not path or not os.path.isfile(path):
        return None, "", "", ""
    title, description, tags = settings.default_details(path)
    return path, title, description, ", ".join(tags)


def publisher_publish(path, upload, title, description, tags, platforms, privacy, account, again, preview):
    """Publish (or preview) one chosen video. A video from the library must lie in the sessions folder; an uploaded one is the person's own file."""
    from shortsflow import settings
    source = upload or path
    if not source:
        return "Pick a video from the list, or add one from this PC."
    if not upload:
        norm = lambda q: os.path.normcase(os.path.abspath(q))
        if not norm(source).startswith(norm(os.path.join(ROOT, "sessions")) + os.sep):
            return "That video is not in this app's sessions folder."
    ok, lines = settings.publish_file(source, title, description, tags, list(platforms or []), privacy=privacy, account=account, home=ROOT,
                                      dry_run=bool(preview), again=bool(again), env_path=ENV_PATH)
    head = "Preview (nothing was sent):" if preview else ("Published:" if ok else "Not published:")
    return head + "\n\n" + "\n\n".join(lines)


def publisher_schedule(path, upload, title, description, tags, platforms, privacy, account, when):
    """Queue the chosen video to be published at a later time. An uploaded file is copied into the sessions folder first so it is still there then."""
    from shortsflow import schedule
    source = upload or path
    if not source:
        return "Pick a video from the list, or add one from this PC.", schedule.markdown(ROOT)
    if upload:
        import shutil
        folder = os.path.join(ROOT, "sessions", "uploads")
        os.makedirs(folder, exist_ok=True)
        source = os.path.join(folder, os.path.basename(upload))
        if os.path.abspath(upload) != os.path.abspath(source):
            shutil.copy2(upload, source)
    else:
        norm = lambda q: os.path.normcase(os.path.abspath(q))
        if not norm(source).startswith(norm(os.path.join(ROOT, "sessions")) + os.sep):
            return "That video is not in this app's sessions folder.", schedule.markdown(ROOT)
    ok, message, _ = schedule.add(ROOT, source, when, title, description, tags, list(platforms or []), privacy=privacy, account=account)
    return message, schedule.markdown(ROOT)


def schedule_cancel(job_id):
    from shortsflow import schedule
    done = schedule.cancel(ROOT, (job_id or "").strip())
    return ("Cancelled." if done else "No waiting job has that id."), schedule.markdown(ROOT)


def with_auto_publish(stream):
    """Pass a run's (log, videos) stream through and, when auto-publish is on, publish the run that just finished and add the result to the log."""
    import time
    from shortsflow import settings
    since = time.time()
    log, last = "", None
    for log, videos in stream:
        last = (log, videos)
        yield log, videos
    try:
        lines = settings.auto_publish(ROOT, since)
    except Exception as e:                 # a publishing problem must never hide a finished video
        lines = [f"Auto-publish failed: {str(e)[:160]}"]
    if lines and last is not None:
        yield last[0] + "\n[Publish] " + "\n[Publish] ".join(lines) + "\n", last[1]


def _cards_from_videos(videos):
    """Fallback cards when the run wrote no results.json: just the files, with generic titles."""
    return [{"index": i, "video": v, "thumbnail": None, "title": f"Short {i}", "description": "", "tags": [], "hook": "",
             "reason": "", "score": None, "label": "unrated", "start": None, "end": None, "duration": None}
            for i, v in enumerate(videos, start=1)]


CAPTION_CHOICES = [("Bold yellow (Hormozi)", "HORMOZI"), ("Pink glow box", "GLOW_BOX"),
                   ("Bouncy gold", "BOUNCE"), ("Clean dark boxes", "MINIMAL"),
                   ("Karaoke sweep", "KARAOKE"), ("Neon glow", "NEON"), ("Subtitle bar", "BAR"),
                   ("Marker sweep", "MARKER"), ("Soft build", "SOFT"), ("Word cut", "WORDCUT"), ("Keyword tone", "NEGATIVE"),
                   ("Handwritten", "HANDWRITTEN"), ("Simple", "SIMPLE"), ("Typewriter", "TYPEWRITER")]
SPOKEN_CHOICES = [("Detect it automatically", "auto"), ("English", "en"), ("Hindi", "hi"), ("Spanish", "es"), ("French", "fr"),
                  ("German", "de"), ("Portuguese", "pt"), ("Italian", "it"), ("Japanese", "ja"), ("Korean", "ko"),
                  ("Chinese", "zh"), ("Russian", "ru"), ("Arabic", "ar"), ("Turkish", "tr")]
try:
    from engine.caption_translate import LANGUAGES as CAPTION_LANGUAGES
except Exception:   # engine not importable yet in some installs: the same list, written out
    CAPTION_LANGUAGES = {"en": "English", "es": "Spanish", "fr": "French", "de": "German", "pt": "Portuguese", "it": "Italian",
                         "nl": "Dutch", "pl": "Polish", "tr": "Turkish", "id": "Indonesian", "vi": "Vietnamese",
                         "hi": "Hindi", "mr": "Marathi", "ru": "Russian", "uk": "Ukrainian", "bg": "Bulgarian", "el": "Greek",
                         "ar": "Arabic", "zh": "Chinese", "ja": "Japanese", "ko": "Korean"}
CAPTION_LANG_CHOICES = [("Same as the video (no translation)", "")] + [(name, code) for code, name in CAPTION_LANGUAGES.items()]
BRAND_POSITIONS = ["top-right", "top-left", "bottom-right", "bottom-left"]


def style_preview(style):
    """Path of the preview still for a caption style (None when the image is missing)."""
    path = os.path.join(ROOT, "assets", "caption_previews", f"{style}.jpg")
    return path if os.path.exists(path) else None


def brand_fields():
    """Saved brand -> values for the brand form."""
    from shortsflow import brand
    b = brand.load(ROOT)
    if not b:
        return "", "", brand.DEFAULT_COLOR, "top-right", None, "No brand saved yet."
    return (b["handle"], b["end_card"], b["color"], b["logo_position"], b["logo"],
            "Your brand is saved. It is added to every short while the box above is ticked.")


def save_brand(logo, handle, end_card, color, position):
    from shortsflow import brand
    try:
        return brand.save(ROOT, logo_path=logo, handle=handle, end_card=end_card, color=color, position=position)
    except ValueError as e:
        raise gr.Error(str(e))


def clear_brand():
    from shortsflow import brand
    brand.clear(ROOT)
    return "", "", brand.DEFAULT_COLOR, "top-right", None, "Brand removed."


def _range_too_long(text):
    """True when `text` is a start-end range longer than a short can be (the tool would silently cut it to a minute)."""
    from engine.moments import parse_time, MAX_SHORT
    m = re.fullmatch(r"(.+?)\s*[-–—]\s*(.+)", text.strip())
    if not m:
        return False
    try:
        return parse_time(m.group(2)) - parse_time(m.group(1)) > MAX_SHORT + 1
    except ValueError:
        return False


def web_picture_layout(filler, game, game_framing, picture, long_form):
    """The --layout of a Start here run. Game footage keeps `single` so the game framing (auto / fit / crop) decides; an explicit
    "whole picture on a blurred background" gives `fit`; everything else is `auto`."""
    if filler:
        return "split_filler"
    if long_form:
        return "auto"
    if picture == "fit" or (game and game_framing == "fit"):
        return "fit"
    return "single" if game else "auto"


def quick_clip(url, upload, clip_count, captions, caption_style="HORMOZI", use_brand=True,
               logo=None, handle="", end_card="", color=None, position="top-right", mode="shorts", minutes=4, find="", cut="", spoken="auto", caption_lang="",
               clean_audio=False, hook_overlay=False, caption_emoji=False, filler=False, filler_video=None, broll=False, auto_zoom=False, cold_open=False,
               auto_edit="none", edit_strength="medium", stat_pops=False, length=30, moments="", about="", visual=False, reuse="", reuse_all="all", drive="", enhance=False, grade="default",
               game=False, game_mix="0.5", caption_position="default", caption_size="default", game_framing="auto", llm_provider="auto",
               visual_template="none", intro_animation="none", outro_animation="none",
               tpl_speaker="", tpl_role="", tpl_show="", tpl_handle="", tpl_headline="", tpl_cta="", shape="9:16", plan_first=False, between="", picture="auto", join_reel=False):
    """The beginner flow: a video in, shorts out, with plain-language progress instead of a raw log.
    Yields (status, log, cards): `cards` feeds the review screen."""
    import time
    source = upload or (url or "").strip()
    refuse_pc_path(source, upload)
    from shortsflow import reuse as _reuse
    if reuse and not source:
        source = _reuse.source_of(reuse)                  # the earlier run's video, so it does not have to be added again
    if not source:
        raise gr.Error("Paste a video link or upload a video file first.")
    session = os.path.join(ROOT, "sessions", time.strftime("web_%Y%m%d_%H%M%S"))
    results = os.path.join(session, "results.json")
    os.makedirs(session, exist_ok=True)
    long_form = mode == "long"
    if picture in ("fit", "crop") and game_framing == "auto":
        game_framing = picture                      # the one plain "Picture" choice also steers game footage
    layout = web_picture_layout(filler, game, game_framing, picture, long_form)
    lang_args = ["--language", (spoken or "auto")]
    if caption_lang:
        lang_args += ["--caption_lang", caption_lang]
    if long_form:   # one highlights video made of the best moments, in story order (landscape, like the source)
        cmd = [*_pipeline_cmd(), "--source_video", source, "--extract_mode", "long",
               "--target_duration", str(_minutes(minutes) * 60), "--skip-upload",
               "--session_dir", session, "--output_json", results]
        if captions:
            cmd += ["--reel_captions"]
        cmd += web_args.template_args(visual_template, intro_animation, outro_animation, tpl_speaker, tpl_role, tpl_show, tpl_handle, tpl_headline, tpl_cta)
    else:
        cmd = [*_pipeline_cmd(), "--source_video", source, "--extract_mode", "shorts",
               "--clip_count", str(_count(clip_count)), "--target_duration", str(_length(length)),
               "--min_duration", str(max(8, round(_length(length) * 0.6))),
               "--smart_crop", "--tighten", "--layout", layout, "--skip-upload",
               "--session_dir", session, "--output_json", results]
        cmd += web_args.filler_args(layout, filler_video)
        cmd += web_args.extras_args(clean_audio, hook_overlay, caption_emoji, bool(captions), broll=broll, auto_zoom=auto_zoom, cold_open=cold_open, stat_pops=stat_pops)
        cmd += web_args.edit_args(auto_edit, edit_strength)
        cmd += web_args.grade_args(grade)
        if captions:
            cmd += ["--use_remotion", "--caption_style", caption_style or "HORMOZI"]
            cmd += web_args.caption_look_args(caption_position, caption_size)
        cmd += web_args.game_args(game, game_mix, game_framing)
        cmd += web_args.template_args(visual_template, intro_animation, outro_animation, tpl_speaker, tpl_role, tpl_show, tpl_handle, tpl_headline, tpl_cta)
        if shape and shape != "9:16":
            cmd += ["--aspect_ratio", shape]
        cmd += web_args.llm_args(llm_provider)
        if (find or "").strip():
            cmd += ["--find", find.strip()]
        if (about or "").strip():
            cmd += ["--user_context", about.strip()]
        if visual:
            cmd += ["--visual_context"]
        if enhance:
            cmd += ["--enhance", "auto"]
        if join_reel:
            cmd += ["--join_reel"]                  # one extra video; the shorts stay as they are
        if (moments or "").strip():
            from engine.moments import parse_moments
            try:
                parse_moments(moments)                                   # a typo is reported here, before the long analysis
            except ValueError as e:
                raise gr.Error(f"Exact times: {e}")
            too_long = [t.strip() for t in re.split(r"[\n,;]+", moments) if t.strip() and _range_too_long(t)]
            if too_long:
                raise gr.Error(f"Exact times: '{too_long[0]}' is longer than a short (about a minute). To search a part of the video, use "
                               "'Only look between' instead: the tool then picks the best moments inside that range.")
            cmd += ["--moments", moments.strip()]
        if (between or "").strip():
            cmd += ["--only_between", between.strip()]
        for phrase in (cut or "").splitlines():
            if phrase.strip():
                cmd += ["--cut", phrase.strip()]
    cmd += lang_args
    if use_brand and not long_form:
        from shortsflow import brand
        if logo or (handle or "").strip() or (end_card or "").strip():
            save_brand(logo, handle, end_card, color, position)   # what is typed in the form counts, even if "Save" was not pressed
        cmd += brand.cli_args(ROOT)
    if reuse:
        keep = reuse_all in (True, "all")
        copied = _reuse.seed_session(os.path.dirname(reuse), session, keep_moments=keep)
        if copied:
            if keep and "--use_cache" not in cmd:
                cmd.append("--use_cache")
            print(f"[Log] Reusing {len(copied)} saved result(s) from the earlier run ({'transcript and all cache' if keep else 'transcript only'}).")
    plan_first = bool(plan_first) and not long_form
    if plan_first:
        cmd.append("--plan_only")
    save_command(session, cmd)
    stream = _stream_clip(cmd, results, long_form, minutes, find, plan_only=True) if plan_first else _stream_clip(cmd, results, long_form, minutes, find)
    yield from _with_drive(stream, drive)

def drive_upload_message(paths, folder):
    """Upload finished videos to a Google Drive folder; returns one plain-language line (never raises)."""
    from engine import drive_upload
    if not drive_upload.folder_id(folder):
        return "⚠️ Not uploaded: that is not a Google Drive folder link."
    try:
        done = drive_upload.upload([p for p in paths if p], folder)
    except Exception as e:
        return f"⚠️ Could not upload to Google Drive: {str(e)[:120]}"
    wanted = len(drive_upload.files_to_send(paths))
    if done and len(done) == wanted:
        return f"☁️ Uploaded {len(done)} video{'s' if len(done) != 1 else ''} to your Google Drive folder."
    return ("⚠️ Not uploaded to Google Drive (sign-in or access failed). One-time set-up: see the top of engine/drive_upload.py."
            if not done else f"⚠️ Uploaded {len(done)} of {wanted} videos to Google Drive.")


def _with_drive(stream, folder):
    """Pass a clip run's (status, log, cards) through; when it ends with cards and a Drive folder was given, upload them and say so."""
    last = None
    for last in stream:
        yield last
    if folder and (folder or "").strip() and last and last[2]:
        status, log, cards = last
        yield f"{status}\n\n☁️ Uploading to Google Drive...", log, cards
        yield f"{status}\n\n{drive_upload_message([c.get('video') for c in cards], folder)}", log, cards


def save_command(session, cmd):
    """Remember the exact command of a run, so it can be continued after a stop or a crash."""
    try:
        with open(os.path.join(session, "command.json"), "w", encoding="utf-8") as f:
            json.dump({"cmd": cmd}, f)
    except OSError:
        pass


def _why(log):
    """The likely cause of a failed run in plain words (engine/friendly_errors), or None."""
    from engine.friendly_errors import explain_run_failure
    return explain_run_failure(log)


def _stream_clip(cmd, results, long_form, minutes, find, plan_only=False):
    """Run the clipping pipeline and stream plain-language progress. Yields (status, log, cards)."""
    from shortsflow import onboarding, review
    progress, seen = onboarding.Progress(), 0
    status = progress.message
    yield status, "", []
    log, videos = "", []
    for log, videos in _run(cmd):
        lines = log.splitlines()
        for line in lines[seen:]:
            status = progress.feed(line)
        seen = len(lines)
        yield progress.display(), log, []
    if plan_only:
        from engine.plan import read_plan
        plan = read_plan(os.path.dirname(results))
        if plan and plan["moments"]:
            picked = sum(not m.get("spare") for m in plan["moments"])
            yield (f"📝 Found {picked} moment(s)" + (f" and {len(plan['moments']) - picked} runner-up(s)" if picked < len(plan["moments"]) else "")
                   + ". Nothing is rendered yet: check and adjust them in the **Review the moments** "
                   "section below, then press **Render these moments**."), log, []
        else:
            yield "❌ No moments were found. " + (_why(log) or "Open 'Technical details' below for the reason."), log, []
        return
    if long_form:
        cards = _cards_from_videos([v for v in videos if os.path.basename(v).startswith(("highlight_reel", "mashup"))] or videos[:1])
        for c in cards:
            c["title"] = "Highlights video"
        if cards:
            yield f"✅ Done! Your highlights video is ready below ({_minutes(minutes)} minutes or less).", log, cards
            return
        yield "❌ No highlights video was made. " + (_why(log) or "Open 'Technical details' below for the reason."), log, []
        return
    cards = review.load_results(results) or _cards_from_videos(videos)
    if not cards and (find or "").strip() and "No moments matching" in log:
        status = f"❌ Nothing in this video matched \"{find.strip()}\". Try other words, or clear that box to let the AI pick the best moments."
    elif not cards and not status.startswith("⚠️"):
        status = "❌ No shorts were made. " + (_why(log) or "Open 'Technical details' below for the reason, or check the setup list above.")
    elif cards:
        status = f"✅ Done! {len(cards)} short{'s' if len(cards) != 1 else ''} ready: review them below."
    yield status, log, cards



def latest_plan(root):
    """The newest Start here session if it has a plan that was not rendered yet: {"session", "moments", "total"}, else None."""
    import time
    from engine.plan import read_plan
    from shortsflow import word_edit
    for d in sorted(glob.glob(os.path.join(root, "sessions", "web_*")), reverse=True)[:1]:
        plan = read_plan(d)
        recent = time.time() - os.path.getmtime(os.path.join(d, "plan.json")) < 24 * 3600 if plan else False    # an old plan does not come back
        if plan and recent and not os.path.isfile(os.path.join(d, "results.json")) and not os.path.isfile(os.path.join(d, "plan_dismissed")):
            words = word_edit.load_words(d)
            ends = [m["end"] for m in plan["moments"]] + [w["end"] for w in words if w.get("end") is not None]
            source = plan.get("source_video") or ""
            from engine.plan import make_preview, framing_from_command, automatic_game_framing
            cmd_saved = (_read_command(d) or {}).get("cmd")
            framing, aspect = framing_from_command(cmd_saved)
            note = ""
            decided = automatic_game_framing(cmd_saved, source, plan["moments"], d) if framing else None
            if decided:                                  # game footage on Automatic: the tool's own decision, shown and used for the render
                framing = decided[0]
                note = (("Whole picture on a blurred background" if framing == "fit" else "Full-screen crop") + f" (decided automatically: {decided[1]}). "
                        "To choose yourself, set \"Picture in the tall frame\" and run the search again.")
            for m in plan["moments"]:          # a small clip per moment, in the shape of the final short, so it can be watched before rendering
                pv = os.path.join(d, "previews", f"m{m['index']}_{framing or 'full'}.mp4")
                m["preview"] = pv if os.path.isfile(pv) else make_preview(source, m["start"], m["end"], pv, framing=framing, aspect=aspect)
            return {"session": d, "source": source, "framing": framing, "aspect": aspect, "framing_note": note, "moments": plan["moments"],
                    "total": max(ends) if ends else 0.0}
    return None


def _read_command(session):
    try:
        with open(os.path.join(session, "command.json"), encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def preview_handler(session, source, index, framing=None, aspect="9:16"):
    """Re-cut one moment's preview for the start and end currently in the boxes."""
    def run(start, end):
        from engine.plan import make_preview
        path = make_preview(source, start, end, os.path.join(session, "previews", f"m{index}_{int(float(start or 0))}_{int(float(end or 0))}_{framing or 'full'}.mp4"),
                            framing=framing, aspect=aspect)
        if not path:
            raise gr.Error("Could not make a preview for those times.")
        return path
    return run


def load_plan():
    return latest_plan(ROOT)


def render_plan(session, *values):
    """Render the reviewed moments: values = keep flags, then starts, then ends (one per moment, in plan order)."""
    from engine.plan import read_plan, moments_text
    from engine.moments import parse_moments
    plan = read_plan(session)
    if not plan:
        raise gr.Error("That plan could not be read.")
    n = len(plan["moments"])
    keeps, starts, ends = values[:n], values[n:2 * n], values[2 * n:3 * n]
    extra = values[3 * n] if len(values) > 3 * n else ""
    chosen = [{"start": a, "end": b} for k, a, b in zip(keeps, starts, ends) if k and a is not None and b is not None]
    try:
        chosen += [{"start": m["start"], "end": m["end"]} for m in parse_moments(extra or "")]      # the user's own moments
    except ValueError as e:
        raise gr.Error(f"Your own moments: {e}")
    if not chosen:
        raise gr.Error("Keep at least one moment, or add your own.")
    text = moments_text(chosen)
    try:
        parse_moments(text)
    except ValueError as e:
        raise gr.Error(f"Moments: {e}")
    with open(os.path.join(session, "command.json"), encoding="utf-8") as f:
        cmd = list(json.load(f)["cmd"])
    while "--plan_only" in cmd:
        cmd.remove("--plan_only")
    if "--moments" in cmd:
        i = cmd.index("--moments")
        del cmd[i:i + 2]
    cmd += ["--moments", text]
    from engine.plan import automatic_game_framing, save_carry
    save_carry(session, plan["moments"])
    decided = automatic_game_framing(cmd, plan.get("source_video"), plan["moments"], session)
    if decided:
        cmd += ["--game_framing", decided[0]]     # the framing the previews showed, so the render matches them
    if "--use_cache" not in cmd:
        cmd.append("--use_cache")                 # the transcript from the analysis is reused
    save_command(session, cmd)
    yield from _stream_clip(cmd, os.path.join(session, "results.json"), False, 4, "")


def dismiss_plan_handler(session):
    def run():
        try:
            open(os.path.join(session, "plan_dismissed"), "w").close()      # a marker, nothing is deleted
        except OSError:
            pass
        return None
    return run


def render_plan_handler(session):
    """A generator function (Gradio only streams progress from a real generator function, not from a lambda that returns one)."""
    def run(*values):
        yield from render_plan(session, *values)
    return run


def unfinished_runs(root):
    """[(label, command.json path)] of the Start here runs that never produced results (stopped, crashed, closed), newest first."""
    out = []
    for d in sorted(glob.glob(os.path.join(root, "sessions", "web_*")), reverse=True)[:30]:
        cmd_file = os.path.join(d, "command.json")
        if not os.path.isfile(cmd_file) or os.path.isfile(os.path.join(d, "results.json")) or os.path.isfile(os.path.join(d, "plan.json")):
            continue
        try:
            with open(cmd_file, "r", encoding="utf-8") as f:
                cmd = json.load(f)["cmd"]
            src = cmd[cmd.index("--source_video") + 1]
        except (OSError, ValueError, KeyError, IndexError):
            continue
        m = re.match(r"web_(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})", os.path.basename(d))
        when = f"{m.group(3)}.{m.group(2)}.{m.group(1)} {m.group(4)}:{m.group(5)}" if m else os.path.basename(d)
        out.append((f"{when} - {os.path.basename(src.rstrip('/'))[:50]}", cmd_file))
    return out[:10]


def reusable_update(kind="clip"):
    return gr.update(choices=_reuse_choices(kind))


def _reuse_choices(kind):
    from shortsflow import reuse
    return reuse.earlier_runs(ROOT, kind)


def unfinished_update():
    return gr.update(choices=unfinished_runs(ROOT))


def continue_run(choice):
    """Continue an unfinished run in its own folder: the same command with --use_cache, so the transcript, the chosen moments and
    every segment that was already cut are reused instead of being redone."""
    if not choice:
        raise gr.Error("Pick an unfinished run first.")
    sessions_root = os.path.realpath(os.path.join(ROOT, "sessions"))
    if os.path.basename(str(choice)) != "command.json" or os.path.commonpath([sessions_root, os.path.realpath(str(choice))]) != sessions_root:
        raise gr.Error("Pick an unfinished run from the list.")     # only a run's own saved settings inside sessions/ may be continued
    try:
        with open(choice, "r", encoding="utf-8") as f:
            cmd = list(json.load(f)["cmd"])
    except (OSError, ValueError, KeyError):
        raise gr.Error("That run's saved settings could not be read.")
    if "--use_cache" not in cmd:
        cmd.append("--use_cache")
    src = cmd[cmd.index("--source_video") + 1] if "--source_video" in cmd else ""
    if src and not src.startswith(("http://", "https://")) and not os.path.exists(src):
        raise gr.Error("The video file is no longer where it was, so this run cannot be continued. Start it again from Start here.")
    session = os.path.dirname(choice)
    long_form = "--extract_mode" in cmd and cmd[cmd.index("--extract_mode") + 1] == "long"
    minutes = 4
    if long_form and "--target_duration" in cmd:
        try:
            minutes = max(1, round(int(cmd[cmd.index("--target_duration") + 1]) / 60))
        except (ValueError, IndexError):
            pass
    find = cmd[cmd.index("--find") + 1] if "--find" in cmd and cmd.index("--find") + 1 < len(cmd) else ""
    yield from _stream_clip(cmd, os.path.join(session, "results.json"), long_form, minutes, find)

def projects_update():
    """(gallery items, results paths) for the 'Your projects' list."""
    from shortsflow import review
    tiles = review.project_tiles(ROOT)
    return (gr.update(value=[(t["thumb"], t["caption"]) for t in tiles], visible=bool(tiles)), [t["results"] for t in tiles],
            gr.update(visible=bool(tiles)))


def open_project(paths, evt: gr.SelectData):
    """A clicked project tile: load that run's shorts into the results area."""
    from shortsflow import review
    idx = evt.index if isinstance(evt.index, int) else (evt.index[0] if evt.index else 0)
    path = paths[idx] if 0 <= idx < len(paths) else None
    cards = review.load_results(path) if path else []
    if not cards:
        raise gr.Error("That project has no shorts left (the files may have been moved or deleted).")
    return f"Opened a project: {len(cards)} short(s).", cards, None


def open_earlier(choice):
    """Load an earlier run into the review screen."""
    from shortsflow import review
    cards = review.load_results(choice) if choice else []
    if not cards:
        raise gr.Error("That run has no shorts left (the files may have been moved or deleted).")
    return f"Opened an earlier run: {len(cards)} short(s).", cards


def earlier_runs():
    from shortsflow import review
    return gr.update(choices=[(name, path) for name, path in review.recent_runs(ROOT)])


def rerender_card(cards, index, style, start, end, cuts=None, caption_y=None):
    """Re-render one short (new caption style and/or start/end) with the run's cached analysis, then refresh its card.
    `cuts` = spans of the original video to remove (click-to-cut words); None leaves the short's cuts as they are."""
    from shortsflow import review
    card = next((c for c in cards or [] if c["index"] == index), None)
    if not card or not card.get("can_rerender"):
        raise gr.Error("This short cannot be edited (the data of its run is missing).")
    skip = getattr(gr, "skip", None)
    yield (skip() if skip else gr.update()), f"⏳ Re-rendering short {index}... this takes about a minute."
    cmd = [sys.executable, "-m", "engine.rerender", card["session_dir"], str(index)]
    if start is not None:
        cmd += ["--start", str(start)]
    if end is not None:
        cmd += ["--end", str(end)]
    if style and card.get("animated_captions"):
        cmd += ["--style", style]
    if cuts is not None:
        from shortsflow import word_edit
        cmd += ["--cuts", word_edit.spans_arg(cuts)]
    if caption_y is not None and card.get("animated_captions") and int(caption_y) != int(card.get("caption_y") or 1150):
        cmd += ["--caption_y", str(int(caption_y))]      # only when the slider was moved
    env =dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONUNBUFFERED="1")
    r = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True, encoding="utf-8", errors="replace", env=env)
    if r.returncode != 0:
        reason = next((ln[len("[Error] "):] for ln in reversed((r.stdout or "").splitlines()) if ln.startswith("[Error] ")),
                      "The re-render failed. Open 'Technical details' or run the same steps again.")
        raise gr.Error(reason)
    fresh = next((c for c in review.load_results(card["results_path"]) if c["index"] == index), None)
    if fresh is None:
        raise gr.Error("The re-rendered short could not be loaded.")
    yield [fresh if c["index"] == index else c for c in cards], f"✅ Short {index} re-rendered."


def rerender_handler(index):
    """A real generator function for one card (a lambda that returns a generator is not treated as streaming by Gradio)."""
    def handler(cards, style, start, end, caption_y=None):
        yield from rerender_card(cards, index, style, start, end, caption_y=caption_y)
    return handler


def word_choices(card):
    """(choices, ticked, hint) for the click-to-cut word boxes of one short."""
    from shortsflow import word_edit
    words = word_edit.load_words(card["session_dir"])
    choices, ticked = word_edit.choices_for(words, card.get("start"), card.get("end"), card.get("cuts"))
    return choices, ticked, word_edit.summary(card.get("cuts") or [])


def cut_words_handler(index):
    """Re-render short `index` without the ticked words (an empty tick list brings every word back)."""
    def handler(cards, ticked, style, start, end, caption_y=None):
        from shortsflow import word_edit
        card = next((c for c in cards or [] if c["index"] == index), None)
        if not card:
            raise gr.Error("This short cannot be edited (the data of its run is missing).")
        words = word_edit.load_words(card["session_dir"])
        yield from rerender_card(cards, index, style, start, end, cuts=word_edit.spans_from_ticks(words, ticked), caption_y=caption_y)
    return handler


def tick_phrase_handler(index):
    """Tick every occurrence of a typed phrase among the words shown for short `index` (keeps the words already ticked)."""
    def handler(cards, phrase, ticked):
        from shortsflow import word_edit
        card = next((c for c in cards or [] if c["index"] == index), None)
        if not card:
            raise gr.Error("This short cannot be edited (the data of its run is missing).")
        words = word_edit.load_words(card["session_dir"])
        shown = [i for _label, i in word_edit.choices_for(words, card.get("start"), card.get("end"))[0]]
        hits = word_edit.phrase_ticks(words, shown, phrase)
        if not hits:
            return gr.update(), "That phrase is not in this short." if (phrase or "").strip() else "Type the words to find first."
        return gr.update(value=sorted(set(ticked or []) | set(hits))), "Ticked. Press 'Cut the ticked words' to remove them."
    return handler


def undo_handler(index):
    def handler(cards):
        return undo_card(cards, index)
    return handler


def undo_card(cards, index):
    from engine.rerender import undo_rerender
    from shortsflow import review
    card = next((c for c in cards or [] if c["index"] == index), None)
    if not card or not undo_rerender(card["session_dir"], index):
        raise gr.Error("There is no earlier version of this short to go back to.")
    fresh = next((c for c in review.load_results(card["results_path"]) if c["index"] == index), None)
    return [fresh if c["index"] == index else c for c in cards], f"↩ Short {index} is back to its earlier version."


def zip_cards(cards):
    from shortsflow import review
    if not cards:
        raise gr.Error("There are no shorts to download yet.")
    import time
    return gr.update(value=review.build_zip(cards, os.path.join(ROOT, "sessions", time.strftime("shorts_%Y%m%d_%H%M%S.zip"))), visible=True)


def _ai_provider_dropdown():
    """The same "AI text provider" choice on every tab that writes or translates text with an AI model."""
    return gr.Dropdown(web_args.AI_PROVIDER_CHOICES, value="auto", label="AI text provider",
                       info="Who writes the titles and translations. Automatic is fine; pick Local to keep the text on this PC (needs Ollama running).")


def _render_settings(with_aspect=True):
    with gr.Accordion("Render settings", open=False):
        with gr.Row():
            caption_style = gr.Dropdown(CAPTION_STYLES, value="HORMOZI", label="Caption style")
            # The choice is offered where it changes the result (clips can be 9:16, 1:1, 4:5 or 16:9).
            aspect_ratio = gr.Dropdown(ASPECTS, value="9:16", label="Aspect ratio") if with_aspect else gr.State("9:16")
        with gr.Row():
            llm_provider = gr.Dropdown(LLM_PROVIDERS, value="auto", label="LLM provider")
            tts_provider = gr.Dropdown(["auto", "edgetts", "elevenlabs", "voicestudio", "local"],
                                       value="auto", label="Voice (TTS) provider")
        use_remotion = gr.Checkbox(value=bool(shutil.which("node")), label="Remotion animated captions (needs Node.js)")   # off by default without Node: the render would fail
    return [caption_style, aspect_ratio, use_remotion, llm_provider, tts_provider]


# the word tick boxes of a long short are a long list: keep them in a box that scrolls
WORDS_CSS = """<style>
.sf-words { max-height: 230px; overflow-y: auto; }
.gradio-container { max-width: 980px !important; margin: 0 auto !important; padding: 0 20px !important; }
.sf-hero { padding: 28px 0 8px; }
.sf-hero h1 { font-size: 30px; font-weight: 700; letter-spacing: -0.02em; margin: 0 0 6px; }
.sf-hero p { margin: 0; font-size: 15px; opacity: .7; }
.sf-hero a { color: inherit; text-decoration: underline; }
.block-info, .gradio-container .info { font-size: 12.5px !important; opacity: .65; line-height: 1.45; display: -webkit-box; -webkit-line-clamp: 1; -webkit-box-orient: vertical; overflow: hidden; }
.block-info:hover, .gradio-container .info:hover, .block:focus-within .block-info { -webkit-line-clamp: unset; opacity: .9; }
.gradio-container label > span, .gradio-container .block-title { font-weight: 600; }
.gradio-container h3 { font-size: 18px; margin: 18px 0 6px; font-weight: 650; }
button.primary { height: 54px; font-size: 16px; font-weight: 650; border-radius: 12px; }
.gradio-container .form { border-radius: 14px; }
.gradio-container .accordion, .gradio-container details { border-radius: 14px; }
.sf-section { margin-top: 18px; }
.sf-progress { padding: 4px 0 10px; }
.sf-stages { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
.sf-stages span { font-size: 12.5px; padding: 3px 11px; border-radius: 999px; border: 1px solid rgba(128,128,128,.35); opacity: .6; }
.sf-stages span.done { opacity: .9; border-color: rgba(34,197,94,.6); }
.sf-stages span.now { opacity: 1; font-weight: 600; border-color: #ea580c; background: rgba(234,88,12,.15); }
.sf-bar { height: 8px; border-radius: 999px; background: rgba(128,128,128,.25); overflow: hidden; }
.sf-bar > div { height: 100%; background: #ea580c; border-radius: 999px; transition: width .4s ease; }
.sf-detail { font-size: 13.5px; margin-top: 8px; opacity: .85; }

</style>"""
from shortsflow.ui.theme import EXTRA_CSS as _EXTRA_CSS      # the mode cards, header and button look (CSS only)
WORDS_CSS += "<style>" + _EXTRA_CSS + "</style>"


PRESENTER_KINDS = {"Person": "human", "Cat": "cat", "Dog": "dog", "Robot": "robot"}


def case_video_ui(*a):
    """The case card's Make button: the form values, the presenter last."""
    sample, consent = a[14], a[15]
    if sample and a[13] == "voice_server" and not consent:
        raise gr.Error("Tick the box under your recording first: only your own voice, or the voice of someone who agreed.")
    yield from case_video(*a[:11], avatar=a[11], transition=a[12], narrator=a[13], voice_sample=sample if a[13] == "voice_server" else None)


def presenter_spec(kind_label, name, skin, hair, hair_color, eye_color, beard, glasses, lashes, lips, outfit, pattern, fur_light, voice=None):
    from engine import avatars
    return avatars.clean({"kind": PRESENTER_KINDS.get(kind_label, "human"), "name": name, "skin": skin, "hair": hair, "hairColor": hair_color,
                          "eyeColor": eye_color, "beard": beard, "glasses": glasses, "lashes": bool(lashes), "lips": lips, "outfit": outfit,
                          "pattern": pattern, "furLight": fur_light, "voice": voice})


def presenter_fields(spec):
    """The builder's field values for a spec (the order of PRESENTER_FIELDS)."""
    kind = next((k for k, v in PRESENTER_KINDS.items() if v == spec["kind"]), "Person")
    from engine import avatars
    return [kind, spec["name"], spec["skin"], spec["hair"], spec["hairColor"], spec["eyeColor"], spec["beard"], spec["glasses"], spec["lashes"],
            spec["lips"], spec["outfit"], spec["pattern"], spec["furLight"], avatars.voice_for(spec)[0]]


def presenter_start_from(name):
    from engine import avatars
    try:
        spec = avatars.load(name, ROOT) or avatars.clean(avatars.PRESETS["alex"])
    except ValueError as e:
        raise gr.Error(str(e))
    return presenter_fields(spec) + [presenter_kind_view(presenter_fields(spec)[0])[0], presenter_kind_view(presenter_fields(spec)[0])[1]]


def presenter_kind_view(kind_label):
    """Show the person parts for a person, the fur parts for an animal (the robot uses the colour of its body and its eye light)."""
    person = kind_label == "Person"
    return gr.update(visible=person), gr.update(visible=kind_label in ("Cat", "Dog"))


def presenter_preview(*fields):
    """The presenter saying a line in its own voice (the line goes to the Edge voice service; without the internet the preview is silent)."""
    from engine import avatars
    import time
    folder = os.path.join(ROOT, "sessions", "presenter_previews")
    out = os.path.join(folder, time.strftime("preview_%H%M%S.mp4"))
    os.makedirs(folder, exist_ok=True)
    spec = presenter_spec(*fields)
    audio = words = None
    note = ""
    try:
        audio, words = avatars.voice_sample(avatars.voice_for(spec)[0], folder)
    except RuntimeError as e:
        note = f" ({e}; the preview is silent.)"
    try:
        return avatars.render_preview(spec, out, words=words, audio=audio), "Drawn, in its voice. Change anything and press Preview again." + note
    except RuntimeError as e:
        return None, str(e)


def presenter_voice_sample(name):
    """The voice of the chosen presenter, for the picker on the Case card (None for off)."""
    from engine import avatars
    try:
        spec = avatars.load(name, ROOT)
        if not spec:
            return None
        return avatars.voice_sample(avatars.voice_for(spec)[0], os.path.join(ROOT, "sessions", "presenter_previews"))[0]
    except (ValueError, RuntimeError):
        return None


def presenter_save(save_name, *fields):
    from engine import avatars
    try:
        key, _ = avatars.save(ROOT, save_name or fields[1], presenter_spec(*fields))
    except ValueError as e:
        return str(e), gr.update(), gr.update()
    picks = avatars.choices(ROOT)
    return (f"Saved as **{key}**. Choose it under Presenter on the Case explainer card (or `--case avatar={key}`).",
            gr.update(choices=picks, value=key), gr.update(choices=[c for c in picks if c[1] != "off"], value=key))


def presenter_from_photo(photo, use_label, consent, *fields):
    from engine import avatars
    if not consent:
        return ["Tick the box first: only use your own face, or the face of someone who agreed."] + [gr.update()] * len(fields)
    try:
        spec, msg = avatars.suggest_from_photo(photo, "gemini" if use_label.startswith("Gemini") else "local", base=presenter_spec(*fields))
    except ValueError as e:
        return [str(e)] + [gr.update()] * len(fields)
    spec["name"] = fields[1] or spec["name"]
    return [msg] + presenter_fields(spec)


def real_presenter_install():
    """Install the talking-head add-on, streaming its log."""
    from engine import talking_head
    import threading
    import queue
    q, done = queue.Queue(), {}

    def work():
        try:
            done["ok"] = talking_head.install(log=q.put)
        except Exception as e:
            q.put(f"[Error] {e}")
            done["ok"] = False
        q.put(None)
    threading.Thread(target=work, daemon=True).start()
    lines = []
    while True:
        line = q.get()
        if line is None:
            break
        lines.append(str(line))
        yield chr(10).join(lines[-40:]), talking_head.status()[1]
    yield chr(10).join(lines[-40:]), talking_head.status()[1]


def real_presenter_preview(photo, consent):
    """The photo saying one sentence (the sentence goes to the Edge voice service; the photo stays on this PC)."""
    from engine import talking_head
    import asyncio
    import time
    if not consent:
        return None, "Tick the box first: only use your own face, or the face of someone who agreed."
    if not photo:
        return None, "Choose a photo first."
    if not talking_head.installed():
        return None, talking_head.status()[1]
    folder = os.path.join(ROOT, "sessions", "presenter_previews")
    os.makedirs(folder, exist_ok=True)
    voice = os.path.join(folder, "real_preview_voice.mp3")
    if not os.path.isfile(voice):
        import edge_tts
        asyncio.run(edge_tts.Communicate("Hi there. I am your host, and I will walk you through it.", "en-US-AndrewMultilingualNeural").save(voice))
    out = os.path.join(folder, time.strftime("real_%H%M%S.mp4"))
    try:
        talking_head.make(photo, voice, out)
    except Exception as e:
        return None, f"Not made: {str(e)[:400]}"
    return out, "Made on this PC. Save it below to use it in a case explainer."


def real_presenter_save(name, photo, consent, voice=None):
    from engine import avatars
    if not consent:
        return "Tick the box first: only use your own face, or the face of someone who agreed.", gr.update(), gr.update()
    try:
        key, _ = avatars.save_photo(ROOT, name, photo, voice=voice)
    except ValueError as e:
        return str(e), gr.update(), gr.update()
    picks = avatars.choices(ROOT)
    return (f"Saved as **{key}**. Choose it under Presenter on the Case explainer card. A full render makes the face talk (GPU minutes); a draft shows the photo still.",
            gr.update(choices=picks, value=key), gr.update(choices=[c for c in picks if c[1] != "off"]))


MODE_KEYS = ["shorts", "clip", "dub", "recap", "reel", "idea", "case", "publish", "settings", "presenter", "voiceover"]       # the columns; "highlights" shares the first one


def web_args_modes():
    """[(label, key)] of the things you can make: the first screen of the app."""
    return [("Shorts", "shorts"), ("Highlights video", "highlights"), ("Dub into another language", "dub"), ("Recap (trip, wedding, event)", "recap"),
            ("Photo reel", "reel"), ("Video from an idea", "idea"), ("Case explainer", "case"), ("Clip tool (all options)", "clip"), ("Publish videos", "publish"), ("Settings", "settings"), ("Presenters", "presenter"), ("Voice-over in your voice", "voiceover")]


def pick_mode(mode):
    """Show the column of the chosen mode (highlights uses the shorts column) and set the hidden format that the shorts form reads."""
    column = "shorts" if mode == "highlights" else mode
    return [gr.update(visible=column == k) for k in MODE_KEYS] + [gr.update(value="long" if mode == "highlights" else "shorts")]


PC_PATH_MESSAGE = ("A file path (or Browse) only works when you open the app on the PC that runs it. "
                   "From another device, add the files with the upload box, or paste a web link.")


def copy_reel_style(upload, path, name, caption_style):
    """Measure a reference reel and save its style as a template. Returns (message, update for the Auto-edit list)."""
    source = upload or (path or "").strip().strip('"')
    if not source:
        return "Upload a reel or give a link or a path first.", gr.update()
    try:
        refuse_pc_path(source, upload)
    except gr.Error as e:
        return str(e), gr.update()
    from engine import style_clone
    try:
        saved, lines = style_clone.clone(source, name, caption_style or "HORMOZI")
    except ValueError as e:
        return f"Not saved: {e}", gr.update()
    shown = os.path.splitext(os.path.basename(saved))[0]
    text = chr(10).join("- " + line for line in lines)
    return (f"Saved as **{shown}**. It is in the Auto-edit style list now (and `--auto_edit {shown}` on the command line).{chr(10)*2}{text}",
            gr.update(choices=web_args.edit_style_choices(), value=shown))


def refuse_pc_path(source, upload):
    """Another device cannot use this PC's files in place: say so plainly (the upload box and web links still work)."""
    if web_args.remote_access() and source and not upload and not web_args.is_web_link(source):
        raise gr.Error(PC_PATH_MESSAGE)


def browse_video(current):
    """Open the system's file dialog and put the chosen video's path in the box (the box is unchanged when cancelled)."""
    from shortsflow.ui import dialogs
    got = dialogs.pick("file", "Choose a video", dialogs.VIDEO_TYPES)
    return got[0] if got else current


def add_recap_folder(current):
    from shortsflow.ui import dialogs
    return dialogs.append_line(current, dialogs.pick("folder", "Choose a folder (one day of the trip)"))


def add_recap_files(current):
    from shortsflow.ui import dialogs
    return dialogs.append_line(current, dialogs.pick("files", "Choose videos", dialogs.VIDEO_TYPES))


def browse_photo_folder(current):
    from shortsflow.ui import dialogs
    got = dialogs.pick("folder", "Choose a photo folder")
    return got[0] if got else current


def build_ui():
    tolerate_missing_ffprobe()
    from shortsflow.ui import dialogs as _dialogs
    browse_ok = _dialogs.available()            # the Browse buttons only where a desktop dialog can be shown (not Docker, not remote)
    with gr.Blocks(title="ShortsFlow AI Studio", **_blocks_theme()) as demo:
        gr.HTML('<div class="sf-hero"><h1><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="34" height="34" aria-hidden="true" style="display:inline-block;vertical-align:-7px;margin-right:10px"><rect x="6" y="6" width="500" height="500" rx="106" fill="#111827" stroke="#ffffff" stroke-opacity=".22" stroke-width="12"/><rect x="64" y="88" width="384" height="88" rx="26" fill="#fff"/><rect x="64" y="224" width="108" height="208" rx="26" fill="#f97316"/><rect x="202" y="224" width="108" height="208" rx="26" fill="#f97316"/><rect x="340" y="224" width="108" height="208" rx="26" fill="#f97316"/></svg>ShortsFlow</h1><p>Clips, explainers, recaps, dubs and publishing. It runs on this PC and nothing leaves it unless you switch on an '
                'online helper. <a href="https://github.com/ghost1412/shortsflow" target="_blank">GitHub</a></p></div>')
        gr.HTML(WORDS_CSS)
        from shortsflow.timeline import DRAG_JS
        demo.load(None, None, None, js=DRAG_JS)
        mode_card = gr.Radio(web_args_modes(), value="shorts", label="What do you want to make?",
                             info="Pick one. Only the steps for that appear below.", elem_id="sf-modes")
        with gr.Column():
            with gr.Column(visible=True) as mode_col_shorts:
                gr.Markdown("### Your video\nPaste a link or upload a file. No account or API key is needed.")
                with gr.Row():
                    with gr.Column():
                        with gr.Row(equal_height=True):
                            with gr.Column(scale=3):
                                q_url = gr.Textbox(label="Video link or file path on this PC", info="A web link, or the full path of a video on this PC: a path is used where it is, nothing is copied.", placeholder="https://www.youtube.com/watch?v=...")
                                if browse_ok:
                                    q_browse = gr.Button("Browse for a video on this PC...", size="sm")
                                    q_browse.click(browse_video, q_url, q_url)
                                q_sample = gr.Button("🎬 No video handy? Try a 2-minute sample", size="sm")
                                q_sample_note = gr.Markdown("")
                            with gr.Column(scale=2):
                                q_upload = gr.File(label="...or upload a video from your computer", file_types=["video"], type="filepath", height=190)
                        q_mode = gr.Radio([("Short vertical clips (TikTok, Reels, Shorts)", "shorts"),
                                           ("One highlights video (long-form, landscape)", "long")],
                                          value="shorts", label="Format", visible=False)
                        with gr.Row():
                            q_count = gr.Number(value=3, minimum=1, precision=0, label="How many shorts?",
                                                info="No limit. If the video does not have that many good moments you get fewer.")
                            q_length = gr.Slider(15, 60, value=30, step=5, label="Length of each short (seconds)",
                                                 info="The aim for each short. Clips end at the end of a sentence, so they can be a few seconds longer or shorter.")
                        q_minutes = gr.Number(value=4, minimum=1, precision=0, label="Highlights video length (minutes)", visible=False,
                                              info="No limit, but never longer than your video. Long reels take longer to make and the file gets big (about 2 GB for 15 minutes).")
                        with gr.Row():
                            q_kind = gr.Dropdown(kind_choices_with_none(), value="", label="What kind of video is it? (optional)",
                                              info="Fills in the edit style, game mode, picture, template and captions in one go. You can change each one under Advanced.")
                            q_picture = gr.Dropdown([("Automatic", "auto"), ("Fill the screen (crop: the sides are cut off)", "crop"),
                                                  ("Whole picture on a blurred background (fit: keeps everything in view)", "fit")],
                                                 value="auto", label="Picture in the tall frame",
                                                 info="Fit and crop are only about the picture. Templates (like Film bars) and edit styles are separate and are under Advanced.")
                        q_kind_note = gr.Markdown("")
                        with gr.Accordion("Advanced: moments, languages, edit style, captions, extras, brand", open=False):
                            with gr.Accordion("Pick the moments (optional)", open=False):
                                q_find = gr.Textbox(label="Only make shorts about...", placeholder="where they talk about pricing",
                                                    info="Describe the part you want. Leave empty to let the AI pick the best moments.")
                                q_between = gr.Textbox(label="Only look between (optional)", placeholder="30:00-60:00", max_lines=1,
                                                       info="The tool still picks the moments, but only inside this part of the video, for example after the first 30 minutes. It listens to the whole video first, so it is not faster.")
                                q_moments = gr.Textbox(label="Or give exact times (one per line)", lines=3, placeholder="7:00-7:45",
                                                       info="Makes shorts from exactly these moments, like a cutscene you spotted. Use minutes:seconds, e.g. 7:00-7:45 or 1:01:40-1:02:30. Leave empty to let the AI choose.")
                                q_about = gr.Textbox(label="What is this video about? (optional)", lines=2, placeholder="God of War 3 story playthrough",
                                                    info="Helps the AI judge which moments matter, for example when the speaker chats while the story happens on screen.")
                                q_visual = gr.Checkbox(label="Look at the picture too (slower)", value=False,
                                                       info="A vision model looks at a few frames of each candidate so the story on screen counts, not only the words. With a Gemini key in .env it uses Gemini (small frames are sent to Google); otherwise it needs a local one in Ollama (ollama pull gemma3:12b) and nothing leaves your PC.")
                                q_cut = gr.Textbox(label="Cut these words or phrases out (one per line)", lines=3, placeholder="you know, so basically",
                                                   info="Every time it is said, that bit is removed from the short.")
                            with gr.Accordion("Languages (optional)", open=False):
                                q_spoken = gr.Dropdown(SPOKEN_CHOICES, value="auto", label="Language spoken in the video")
                                q_caption_lang = gr.Dropdown(CAPTION_LANG_CHOICES, value="", label="Captions in...",
                                                             info="Translates the captions with AI (a free Groq key or Ollama is needed). "
                                                                  "Chinese, Japanese and Korean fonts download once, the first time you use them.")
                            with gr.Accordion("Edit style and look", open=False):
                                q_edit = gr.Dropdown(web_args.EDIT_STYLE_CHOICES, value="none", label="Auto-edit style",
                                                     info="Edits like an editor: cuts pauses and ums, zooms, cutaways, a teaser opening, colour and sound effects, "
                                                          "chosen for this kind of video. Turns on animated captions.")
                                q_edit_strength = gr.Radio(web_args.EDIT_STRENGTH_CHOICES, value="medium", label="How much editing",
                                                           info="Subtle keeps it quiet; Hyped uses everything.")
                                q_look = template_controls(" For a highlights video the template shows at the start and end, and the covers on the first and last second.")
                                q_grade = gr.Dropdown(web_args.COLOR_GRADE_CHOICES, value="default", label="Colour filter",
                                                      info="A colour look for the whole short. Automatic uses the Auto-edit style's own look (Hype: vibrant action, "
                                                           "Vlog: cinematic warm); pick one here to override it.")
                            with gr.Accordion("Captions", open=False):
                                q_captions = gr.Checkbox(value=bool(shutil.which("node")), label="Add animated captions",
                                                         info="Needs Node.js (nodejs.org). Untick if it is not installed.")
                                q_style = gr.Dropdown(CAPTION_CHOICES, value="HORMOZI", label="Caption style",
                                                   info="Only used when animated captions are on.")
                                q_style_img = gr.Image(value=style_preview("HORMOZI"), show_label=False, interactive=False, height=300)
                            with gr.Accordion("Game footage and caption position (optional)", open=False):
                                q_game = gr.Checkbox(label="This is game footage", value=False,
                                                     info="Picks story moments (cutscenes, dialogue) AND action moments (fights, gameplay, even with nobody talking), and keeps the whole screen in frame so the minimap and the game's own subtitles are not cut off.")
                                q_game_mix = gr.Dropdown(web_args.GAME_MIX_CHOICES, value="0.5", label="Story or action",
                                                         info="How many of the shorts are story moments and how many are action. Only used for game footage.")
                                q_game_frame = gr.Dropdown(web_args.GAME_FRAMING_CHOICES, value="auto", label="Framing for game footage",
                                                           info="Automatic looks at frames of the chosen moments: a HUD or subtitles at the sides keep the whole picture over blurred bars, a clean picture gets a full-screen portrait crop.")
                                with gr.Row():
                                    q_cap_pos = gr.Dropdown(web_args.CAPTION_POSITION_CHOICES, value="default", label="Caption position",
                                                            info="Where the animated captions sit. Normal height is the default.")
                                    q_cap_size = gr.Dropdown(web_args.CAPTION_SIZE_CHOICES, value="default", label="Caption size",
                                                             info="Size of the animated captions.")
                            with gr.Accordion("Extras (optional)", open=False):
                                q_clean = gr.Checkbox(label="Clean up the sound", info="Removes background noise and evens out the volume.")
                                q_join = gr.Checkbox(label="Also join the shorts into one video", info="Besides the separate shorts, one video with all of them in order, with smooth transitions. Saved as reel_joined.mp4 in this run's folder (sessions/). Only for several shorts, not for a highlights video.")
                                q_enhance = gr.Checkbox(label="Auto-enhance the picture", info="Like an editor: each short is measured and a dark clip is lifted, a colour cast reduced, a dull one given a little colour, plus light sharpening. Only what is off is corrected. On your PC; it cannot add detail that is not there.")
                                q_hook = gr.Checkbox(label="Big title at the start", info="Shows the short's hook as a title for the first 3 seconds. Needs animated captions.")
                                q_emoji = gr.Checkbox(label="Emoji next to key words in the captions", info="Needs animated captions.")
                                q_filler = gr.Checkbox(label="Satisfying video underneath", info="Your clip on top, looping gameplay or satisfying footage below (shorts only). Without a file below, a video from assets/backgrounds/local or a free stock clip is used.")
                                q_filler_file = gr.File(label="Footage for the bottom half (optional)", file_types=["video"], type="filepath")
                                q_broll = gr.Checkbox(label="Stock cutaways on key words (B-roll)", info="A short stock clip over the upper part of the picture when a thing like \"money\" or \"car\" is said. Needs a free Pexels key (PEXELS_API_KEY) or clips in assets/backgrounds/local; otherwise nothing is added.")
                                q_zoom = gr.Checkbox(label="Zoom in on key moments", info="A subtle punch-in on numbers and strong words. Needs animated captions; skipped with the satisfying-video layout.")
                                q_cold = gr.Checkbox(label="Start with the best line (cold open)", info="The strongest sentence of each clip plays first as a 2-6 second teaser, then the clip starts from the beginning.")
                                q_stats = gr.Checkbox(label="Show numbers big (pop-ups)", info="When a striking number like $200 or 73% is said, it appears big on screen. Needs animated captions.")
                            with gr.Accordion("Your brand: logo, @handle, end card", open=False):
                                q_brand_on = gr.Checkbox(value=True, label="Add my brand to the shorts")
                                q_logo = gr.Image(label="Logo (PNG with a transparent background works best)", type="filepath",
                                                  height=140, sources=["upload"])
                                with gr.Row():
                                    q_handle = gr.Textbox(label="@handle", placeholder="@mychannel")
                                    q_color = gr.ColorPicker(label="Accent colour", value="#FFEA00")
                                with gr.Row():
                                    q_endcard = gr.Textbox(label="End card text (last 2 seconds)", placeholder="Follow for more")
                                    q_pos = gr.Dropdown(BRAND_POSITIONS, value="top-right", label="Logo position")
                                q_brand_msg = gr.Markdown("No brand saved yet.")
                                with gr.Row():
                                    q_brand_save = gr.Button("Save my brand", variant="secondary")
                                    q_brand_clear = gr.Button("Remove brand")
                            with gr.Accordion("Save these settings as my template", open=False):
                                gr.Markdown("Keeps the Auto-edit style, caption style, extras, colour grade, visual template and covers chosen above under a name, "
                                            "so you can pick them again in one step (or use them on the command line).")
                                q_tpl_name = gr.Textbox(label="Template name", placeholder="my-channel", max_lines=1)
                                q_tpl_save = gr.Button("Save as a template", variant="secondary")
                                q_tpl_msg = gr.Markdown("")
                            with gr.Accordion("Copy the style of a reel", open=False):
                                gr.Markdown("Give a reel whose editing you like (a file, or a link: the video is downloaded to this PC first). It is measured on this PC (nothing is sent anywhere, the reel is only read): how fast the "
                                            "shots change, the colour and the loudness. Pauses, zooms and cutaway pictures are then set to suit that pace, and the result "
                                            "is saved as a template in the Auto-edit list. It is a close match in rhythm and look, **not a copy**: captions, graphics, "
                                            "music and the reel's footage are not reused.")
                                q_ref_file = gr.File(label="Reference reel (upload)", file_types=["video"], type="filepath")
                                q_ref_path = gr.Textbox(label="Or a link (YouTube, Instagram, TikTok, any public video link) or the path of a video on this PC", max_lines=1)
                                q_ref_name = gr.Textbox(label="Template name", placeholder="like-that-reel", max_lines=1)
                                q_ref_btn = gr.Button("Copy this style", variant="secondary")
                                q_ref_msg = gr.Markdown("")
                        q_plan_first = gr.Checkbox(label="Let me review the moments first", value=False,
                                                   info="Finds the moments, then stops: you see each one on a timeline, adjust start and end or drop it, and only then it is rendered. Short clips only.")
                        q_btn = gr.Button("✨ Make my shorts", variant="primary")
                        q_stop = gr.Button("⏹ Stop", variant="stop", visible=False)          # shown only while a run is going
                        q_status = gr.Markdown("Waiting for a video...")
                q_cards = gr.State([])
                q_plan = gr.State(None)

                @gr.render(inputs=q_plan)
                def show_plan(plan):
                    """Before rendering: every chosen moment with a timeline, start/end boxes and a keep box."""
                    if not plan or not plan.get("moments"):
                        return
                    from shortsflow import timeline as _tl
                    n_spare = sum(bool(m.get("spare")) for m in plan["moments"])
                    gr.Markdown(f"### Review the moments: {len(plan['moments']) - n_spare} found\nNothing is rendered yet. Watch each one, adjust the start and end, untick a moment to drop it, then render."
                                + (f" Below them are {n_spare} runner-up(s) the tool ranked next: tick one to render it too." if n_spare else "")
                                + (f"\n\n**Picture:** {plan['framing_note']}" if plan.get("framing_note") else ""))
                    moms = plan["moments"]
                    total = plan.get("total") or 0.0
                    keeps, t0s, t1s = [], [], []
                    for m in moms:
                        others = [(o["start"], o["end"]) for o in moms if o["index"] != m["index"]]
                        with gr.Group():
                            score = f" · {int(m['score'])}/100" if isinstance(m.get("score"), (int, float)) else ""
                            keep = gr.Checkbox(value=not m.get("spare"), interactive=True,      # a runner-up is offered, not chosen
                                               label=(f"Runner-up (tick to render it too): {m['title']}{score}" if m.get("spare") else f"{m['title']}{score}"))
                            if m.get("reason"):
                                gr.Markdown(f"_{m['reason']}_")
                            with gr.Row(equal_height=False):
                                with gr.Column(scale=2, min_width=240):
                                    vid = gr.Video(value=m.get("preview"), height=230, interactive=False, show_label=False,
                                                   label="Preview of this moment (small copy; the render is full quality)")
                                with gr.Column(scale=3, min_width=300):
                                    with gr.Row():
                                        t0 = gr.Number(value=m["start"], label="Start (seconds in the original video)", precision=1, minimum=0, interactive=True)
                                        t1 = gr.Number(value=m["end"], label="End (seconds)", precision=1, minimum=0, interactive=True)
                                    refresh = gr.Button("▶ Update the preview for these times", size="sm")
                                    refresh.click(preview_handler(plan["session"], plan.get("source"), m["index"], plan.get("framing"), plan.get("aspect") or "9:16"), [t0, t1], vid)
                                    strip = _tl.timeline_html(m["start"], m["end"], None, total, others)
                                    if strip:
                                        box = gr.HTML(strip)
                                        with gr.Row():
                                            for lbl, d, is_start in (("Start -1", -1, True), ("Start +1", 1, True), ("End -1", -1, False), ("End +1", 1, False)):
                                                b = gr.Button(lbl, size="sm")
                                                b.click(lambda a, e, d=d, st=is_start, t=total, ot=others: _tl.nudge_view(a, e, d, st, t, None, ot),
                                                        [t0, t1], [t0, t1, box])
                                        for inp in (t0, t1):
                                            inp.change(lambda a, e, t=total, ot=others: _tl.timeline_html(a, e, None, t, ot) or gr.update(), [t0, t1], box)
                        keeps.append(keep)
                        t0s.append(t0)
                        t1s.append(t1)
                    own = gr.Textbox(label="Add your own moments (optional, one per line)", lines=2, placeholder="7:00-7:45",
                                     info="Rendered together with the ones kept above. Minutes:seconds, e.g. 7:00-7:45 or 1:01:40-1:02:30.")
                    dismiss = gr.Button("Discard this plan", size="sm")
                    dismiss.click(dismiss_plan_handler(plan["session"]), None, q_plan)
                    go_plan = gr.Button("Render these moments", variant="primary")
                    go_plan.click(render_plan_handler(plan["session"]), [*keeps, *t0s, *t1s, own], [q_status, q_log, q_cards]
                                  ).then(lambda: None, None, q_plan)

                @gr.render(inputs=q_cards)
                def show_review(cards):
                    """One card per short: preview, score, copy-ready title/description/tags, and a remove button."""
                    from shortsflow import review
                    if not cards:
                        return
                    gr.Markdown("### Your shorts")
                    for c in cards:
                        with gr.Row(equal_height=False):
                            try:
                                gr.Video(value=c["video"], height=420, interactive=False, show_label=False, scale=1, min_width=240)
                            except Exception:   # no preview (unusual video setup): offer the file instead of breaking the page
                                gr.File(value=c["video"], label="Download this short", interactive=False, scale=1, min_width=240)
                            with gr.Column(scale=2):
                                score = f"{c['label'].title()} ({int(c['score'])}/100)" if c.get("score") is not None else "Not rated"
                                dur = f" · {c['duration']:.0f}s" if c.get("duration") else ""
                                gr.Markdown(f"### {c['title']}\n**{score}**{dur}" + (f"  \n_{c['reason']}_" if c.get("reason") else "")
                                            + (f"  \n🎬 Edited: {c['edit_summary']}" if c.get("edit_summary") else "")
                                            + ("  \n⚠️ Fallback pick: the analysis failed, so this is a fixed window, not a chosen moment." if c.get("fallback") else ""))
                                with gr.Accordion("Title, description and tags (to copy)", open=False):
                                    gr.Textbox(value=review.card_text(c), lines=6, interactive=False, show_label=False,
                                               placeholder="No title or description was written (it needs an AI key or Ollama).")
                                if c.get("title_variants"):
                                    with gr.Accordion("Other title ideas", open=False):
                                        gr.Textbox(value=review.variants_text(c), lines=3, interactive=False, show_label=False)
                                with gr.Row():
                                    up = gr.Button("👍 Good pick", size="sm")
                                    down = gr.Button("👎 Not good", size="sm")
                                    fb = gr.Markdown("")
                                up.click(lambda c=c: rate_clip(c, True), None, fb)
                                down.click(lambda c=c: rate_clip(c, False), None, fb)
                                rm = gr.Button("Remove this short", size="sm")
                                rm.click(lambda cs, i=c["index"]: [x for x in cs if x["index"] != i], q_cards, q_cards)
                                if c.get("can_rerender"):
                                    with gr.Accordion("Edit this short: style, start and end", open=False):
                                        if c.get("animated_captions"):
                                            st = gr.Dropdown(CAPTION_CHOICES, value=c.get("caption_style") or "HORMOZI", label="Caption style", interactive=True)
                                        else:
                                            st = gr.State(None)
                                            gr.Markdown("_Caption styles apply when animated captions are on. You can still change the start and end._")
                                        with gr.Row():
                                            t0 = gr.Number(value=c.get("start"), label="Start (seconds in the original video)", precision=1, minimum=0, interactive=True)
                                            t1 = gr.Number(value=c.get("end"), label="End (seconds)", precision=1, minimum=0, interactive=True)
                                        from shortsflow import timeline as _tl, word_edit as _we
                                        _words = _we.load_words(c["session_dir"])
                                        _total = _tl.source_length(_words, cards)
                                        _others = [(o.get("start"), o.get("end")) for o in cards if o["index"] != c["index"]]
                                        _strip = _tl.timeline_html(c.get("start"), c.get("end"), c.get("cuts"), _total, _others)
                                        if _strip:
                                            _strip_box = gr.HTML(_strip)
                                            with gr.Row():
                                                for _lbl, _d, _is_start in (("Start -1 s", -1, True), ("Start +1 s", 1, True),
                                                                            ("End -1 s", -1, False), ("End +1 s", 1, False)):
                                                    _b = gr.Button(_lbl, size="sm")
                                                    _b.click(lambda a, b, d=_d, s=_is_start, t=_total, cu=c.get("cuts"), ot=_others:
                                                             _tl.nudge_view(a, b, d, s, t, cu, ot),
                                                             [t0, t1], [t0, t1, _strip_box])
                                            for _box in (t0, t1):     # typed values redraw the strip too
                                                _box.change(lambda a, b, t=_total, cu=c.get("cuts"), ot=_others:
                                                            _tl.timeline_html(a, b, cu, t, ot) or gr.update(), [t0, t1], _strip_box)
                                        if c.get("animated_captions"):
                                            cy = gr.Slider(300, 1700, value=c.get("caption_y") or 1150, step=10,
                                                           label="Caption height (pixels from the top of the 1920 px tall short; lower number = higher up)",
                                                           interactive=True)
                                        else:
                                            cy = gr.State(None)
                                        with gr.Row():
                                            go = gr.Button("Re-render this short", size="sm", variant="secondary")
                                            back = gr.Button("Undo last change", size="sm")
                                        go.click(rerender_handler(c["index"]), [q_cards, st, t0, t1, cy], [q_cards, q_status])
                                        back.click(undo_handler(c["index"]), q_cards, [q_cards, q_status])
                                        choices, ticked, hint = word_choices(c)
                                        if choices:
                                            gr.Markdown(f"**Cut words out.** Tick the words you do not want, then press the button. {hint}")
                                            wd = gr.CheckboxGroup(choices, value=ticked, label="Words in this short", interactive=True,
                                                                  elem_classes=["sf-words"])
                                            with gr.Row():
                                                wfind = gr.Textbox(label="Or type a phrase to tick", placeholder="for example: you know what", scale=3)
                                                wfind_btn = gr.Button("Tick phrase", size="sm", scale=1)
                                            wgo = gr.Button("Cut the ticked words", size="sm", variant="secondary")
                                            wfind_btn.click(tick_phrase_handler(c["index"]), [q_cards, wfind, wd], [wd, q_status])
                                            wgo.click(cut_words_handler(c["index"]), [q_cards, wd, st, t0, t1, cy], [q_cards, q_status])

                q_proj_paths = gr.State([])
                q_proj_title = gr.Markdown("### Your projects", visible=False)
                q_projects = gr.Gallery(value=[], columns=4, rows=2, elem_id="sf-projects", height="auto", allow_preview=False, show_label=False,
                                        interactive=False, visible=False, object_fit="cover")
                with gr.Row():
                    q_zip_btn = gr.Button("⬇ Download all as .zip")
                    q_zip = gr.File(label="Your download", interactive=False, visible=False)
                with gr.Accordion("Tools and settings: earlier runs, Google Drive, setup check, AI key, technical log", open=False):
                    with gr.Accordion("Earlier runs: open, continue or reuse", open=False):
                        with gr.Tabs():
                            with gr.Tab("Open a finished run"):
                                q_runs = gr.Dropdown(label="Earlier runs", choices=[], interactive=True)
                                q_open = gr.Button("Open")
                            with gr.Tab("Continue one that stopped"):
                                gr.Markdown("A run that was stopped, closed or crashed carries on where it stopped: the analysis and the pieces "
                                            "already cut are reused.")
                                q_unfinished = gr.Dropdown(label="Unfinished runs", choices=[], interactive=True)
                                q_continue = gr.Button("Continue")
                            with gr.Tab("Run again, reusing its work"):
                                gr.Markdown("Pick an earlier run, change any setting above (captions, brand, extras...) and press the start button. "
                                            "The slow steps are skipped, so only the final rendering is done again, and you do not have to add the video again.")
                                q_reuse = gr.Dropdown(label="Earlier run to reuse", choices=[], interactive=True, value=None)
                                q_reuse_all = gr.Radio([("Skip transcription only (pick the moments again)", "transcript"),
                                                        ("Skip everything already done (transcript, moments, cut pieces)", "all")],
                                                       value="all", label="What to skip",
                                                       info="Choose \"Skip transcription only\" when you change the clip count, length or layout.")
                    with gr.Accordion("Upload the finished videos to Google Drive (optional)", open=False):
                        gr.Markdown("Paste a Drive folder link; the finished videos are uploaded when the run is done. The first time you sign in with Google "
                                    "(one-time set-up: see the top of `engine/drive_upload.py`). Nothing is uploaded unless you fill this in.")
                        q_drive = gr.Textbox(label="Google Drive folder link", placeholder="https://drive.google.com/drive/folders/...")
                    with gr.Accordion("Is my computer ready?", open=False):
                        q_check = gr.Markdown(setup_status())
                        gr.Button("Check again").click(setup_status, None, q_check)
                    with gr.Accordion("Want AI-written titles and descriptions? (optional, free)", open=False):
                        gr.Markdown("Pick any AI provider you have a key for. You can skip this; your shorts are made either way "
                                    "(with Ollama running on this PC no key is needed). The key is saved in your local `.env` file.")
                        q_llm = _ai_provider_dropdown()
                        q_key_provider = gr.Dropdown(web_args.LLM_KEY_CHOICES, value="groq", label="Provider")
                        q_key_help = gr.Markdown(web_args.llm_key_help("groq"))
                        q_key = gr.Textbox(label="API key", type="password")
                        q_key_msg = gr.Markdown()
                        q_key_provider.change(web_args.llm_key_help, q_key_provider, q_key_help)
                        gr.Button("Save key").click(save_llm_key, [q_key_provider, q_key], q_key_msg)
                    with gr.Accordion("Technical details", open=False):
                        q_log = gr.Textbox(label="Full log", lines=14, max_lines=14, autoscroll=True)
                q_style.change(style_preview, q_style, q_style_img)
                q_kind.change(apply_kind, q_kind, [q_edit, q_game, q_picture, q_look[0], q_style, q_kind_note])
                q_mode.change(lambda m: (gr.update(visible=m == "shorts"), gr.update(visible=m == "shorts"), gr.update(visible=m == "long")),
                              q_mode, [q_count, q_length, q_minutes])
                brand_form = [q_handle, q_endcard, q_color, q_pos, q_logo, q_brand_msg]
                q_brand_save.click(save_brand, [q_logo, q_handle, q_endcard, q_color, q_pos], q_brand_msg)
                q_brand_clear.click(clear_brand, None, brand_form)
                demo.load(brand_fields, None, brand_form)
                from shortsflow import sample as _sample
                q_sample.click(_sample.use_sample, None, [q_url, q_upload, q_sample_note])
                def _save_template(name, edit, style, clean, hook, emoji, broll, zoom, cold, stats, grade, tpl, intro, outro, *texts):
                    ok, msg = web_args.save_look_template(name, edit, style, clean, hook, emoji, broll, zoom, cold, stats, grade, tpl, intro, outro,
                                                          text=dict(zip(web_args.TEMPLATE_TEXT_SLOTS, texts)))
                    if not ok:
                        return msg, gr.update()
                    new = (name or "").strip().lower().replace(" ", "-")
                    return msg, gr.update(choices=web_args.edit_style_choices(), value=new if new else edit)
                q_ref_btn.click(copy_reel_style, [q_ref_file, q_ref_path, q_ref_name, q_style], [q_ref_msg, q_edit])
                q_tpl_save.click(_save_template, [q_tpl_name, q_edit, q_style, q_clean, q_hook, q_emoji, q_broll, q_zoom, q_cold, q_stats, q_grade,
                                                  *q_look[:9]], [q_tpl_msg, q_edit])
                q_run = q_btn.click(quick_clip, [q_url, q_upload, q_count, q_captions, q_style, q_brand_on, q_logo, q_handle, q_endcard, q_color, q_pos, q_mode, q_minutes, q_find, q_cut, q_spoken, q_caption_lang,
                             q_clean, q_hook, q_emoji, q_filler, q_filler_file, q_broll, q_zoom, q_cold, q_edit, q_edit_strength, q_stats, q_length, q_moments, q_about, q_visual, q_reuse, q_reuse_all, q_drive, q_enhance, q_grade,
                             q_game, q_game_mix, q_cap_pos, q_cap_size, q_game_frame, q_llm, *q_look, q_plan_first, q_between, q_picture, q_join],
                            [q_status, q_log, q_cards]).then(load_plan, None, q_plan).then(projects_update, None, [q_projects, q_proj_paths, q_proj_title]).then(
                    lambda: gr.update(visible=False), None, q_stop)
                q_btn.click(lambda: gr.update(visible=True), None, q_stop)
                q_cont_run = q_continue.click(continue_run, q_unfinished, [q_status, q_log, q_cards]).then(lambda: gr.update(visible=False), None, q_stop)
                q_continue.click(lambda: gr.update(visible=True), None, q_stop)
                q_stop.click(stop_jobs, None, q_status, cancels=[q_run, q_cont_run]).then(unfinished_update, None, q_unfinished).then(
                    lambda: gr.update(visible=False), None, q_stop)
                demo.load(unfinished_update, None, q_unfinished)
                demo.load(load_plan, None, q_plan)
                demo.load(projects_update, None, [q_projects, q_proj_paths, q_proj_title])
                q_projects.select(open_project, q_proj_paths, [q_status, q_cards, q_plan])          # an unrendered plan comes back after a refresh
                demo.load(lambda: reusable_update('clip'), None, q_reuse)
                q_zip_btn.click(zip_cards, q_cards, q_zip)
                q_open.click(open_earlier, q_runs, [q_status, q_cards]).then(lambda: None, None, q_plan)
                demo.load(earlier_runs, None, q_runs)

            with gr.Column(visible=False) as mode_col_clip:
                with gr.Row():
                    with gr.Column():
                        url = gr.Textbox(label="Video link or file path on this PC", info="A web link, or the full path of a video on this PC (used where it is, nothing is copied).", placeholder="https://www.youtube.com/watch?v=...")
                        if browse_ok:
                            clip_browse = gr.Button("Browse for a video on this PC...", size="sm")
                            clip_browse.click(browse_video, url, url)
                        upload = gr.File(label="...or upload a video", file_types=["video"], type="filepath")
                        with gr.Row():
                            clip_count = gr.Number(value=3, minimum=1, precision=0, label="Number of clips", info="No limit.")
                            target_duration = gr.Slider(15, 60, value=30, step=5, label="Target length (s)", info="Shorts are never longer than 60 seconds.")
                        layout = gr.Radio([("One picture, face-tracked crop", "single"), ("Automatic: picks per clip", "auto"),
                                           ("Always cut to whoever speaks", "active"), ("Two speakers, stacked", "split"),
                                           ("Clip on top, satisfying video below", "split_filler"), ("Whole picture on a blurred background", "fit")],
                                          value="single", label="Picture in the tall frame",
                                          info="Pick how the picture fills the frame. Templates and edit styles are separate (under Extras).")
                        with gr.Row():
                            smart_crop = gr.Checkbox(value=True, label="Face-tracking 9:16 crop")
                            tighten = gr.Checkbox(value=True, label="Remove silences")
                            broll = gr.Checkbox(label="Auto B-roll")
                            srt = gr.Checkbox(label="Export .srt")
                        clip_settings = _render_settings(with_aspect=True)
                        with gr.Accordion("Game footage and caption position (optional)", open=False):
                            clip_game = gr.Checkbox(label="This is game footage", value=False,
                                                    info="Picks story moments (cutscenes, dialogue) AND action moments (fights, gameplay), and keeps the whole screen in frame (Framing \"single\" becomes \"fit\").")
                            clip_game_mix = gr.Dropdown(web_args.GAME_MIX_CHOICES, value="0.5", label="Story or action")
                            clip_game_frame = gr.Dropdown(web_args.GAME_FRAMING_CHOICES, value="auto", label="Framing for game footage",
                                                          info="Automatic picks per video. Only used for game footage with the face-tracked crop picture.")
                            with gr.Row():
                                clip_cap_pos = gr.Dropdown(web_args.CAPTION_POSITION_CHOICES, value="default", label="Caption position")
                                clip_cap_size = gr.Dropdown(web_args.CAPTION_SIZE_CHOICES, value="default", label="Caption size")
                        with gr.Accordion("Extras", open=False):
                            with gr.Row():
                                clip_clean = gr.Checkbox(label="Clean audio", info="Noise reduction + loudness to about -14 LUFS")
                                clip_hook = gr.Checkbox(label="Hook title overlay", info="Needs Remotion captions")
                                clip_emoji = gr.Checkbox(label="Caption emoji", info="Needs Remotion captions")
                                clip_zoom = gr.Checkbox(label="Auto zoom", info="Punch-in on key words; needs Remotion captions, skipped for the stacked satisfying-video picture")
                                clip_cold = gr.Checkbox(label="Cold open", info="Strongest line first as a short teaser, then the clip")
                                clip_stats = gr.Checkbox(label="Number pop-ups", info="Striking numbers shown big when said; needs Remotion captions")
                            clip_filler = gr.File(label="Footage for the bottom half (for the clip-on-top picture)", file_types=["video"], type="filepath")
                            clip_spoken = gr.Dropdown(SPOKEN_CHOICES, value="en", label="Language spoken in the video")
                            with gr.Row():
                                clip_edit = gr.Dropdown(web_args.EDIT_STYLE_CHOICES, value="none", label="Auto-edit style")
                                clip_edit_strength = gr.Radio(web_args.EDIT_STRENGTH_CHOICES, value="medium", label="How much editing")
                            clip_look = template_controls(with_shape=False)      # the Clip tab has the aspect ratio in its render settings
                        clip_btn = gr.Button("Find viral clips", variant="primary")
                        clip_stop = gr.Button("⏹ Stop", variant="stop")
                        clip_videos = gr.Files(label="Rendered clips", height=110)
                        clip_log = gr.Textbox(label="Log", lines=10, max_lines=10, autoscroll=True)
                clip_run = clip_btn.click(
                    clip_video,
                    [url, upload, clip_count, target_duration, layout, smart_crop, tighten, broll, srt, *clip_settings,
                     clip_clean, clip_hook, clip_emoji, clip_filler, clip_zoom, clip_cold,
                     clip_spoken, clip_edit, clip_edit_strength, clip_stats,
                     clip_game, clip_game_mix, clip_cap_pos, clip_cap_size, clip_game_frame, *clip_look],
                    [clip_log, clip_videos],
                )
                clip_stop.click(stop_jobs, None, clip_log, cancels=[clip_run])

            with gr.Column(visible=False) as mode_col_voiceover:
                gr.Markdown("### Read a script in your own voice\n"
                            "Paste a script and give a recording of your voice; you get an audio file. The voice is copied by a voice server running on this PC "
                            "(VoiceStudio, F5-TTS or XTTS; set its address as VOICE_STUDIO_URL in `.env`), so nothing leaves the PC. "
                            "Use only your own voice, or the voice of someone who agreed. The tone changes the pace for sure; how much more it changes depends on the server.")
                with gr.Accordion("Set up the voice server (once)", open=False):
                    gr.Markdown("Installs a voice-cloning model (Chatterbox) with its own Python in your user folder: about 5.5 GB of downloads, run on this PC's "
                                "graphics card (an NVIDIA card with 6 GB or more is best; on the processor alone it is very slow). Close games first. Nothing leaves the PC.")
                    vo_srv_status = gr.Markdown(voice_server_status())
                    with gr.Row():
                        vo_install = gr.Button("Install the voice server")
                        vo_start = gr.Button("Start")
                        vo_srv_stop = gr.Button("Stop")
                    vo_srv_log = gr.Textbox(label="Setup log", lines=8, max_lines=8, autoscroll=True)
                    vo_inst_run = vo_install.click(voice_server_install, None, [vo_srv_status, vo_srv_log])
                    vo_start.click(lambda: voice_server_toggle("start"), None, vo_srv_status)
                    vo_srv_stop.click(lambda: voice_server_toggle("stop"), None, vo_srv_status)
                vo_script = gr.Textbox(label="Script", lines=8, placeholder="Paste what should be read...")
                vo_sample = gr.Audio(label="A recording of your voice (10-30 seconds, clean, only you)", sources=["upload", "microphone"], type="filepath")
                vo_tone = gr.Dropdown([("Neutral", "neutral"), ("Warm", "warm"), ("Excited", "excited"), ("Calm", "calm"), ("Serious", "serious"),
                                       ("Dramatic", "dramatic"), ("Sad", "sad")], value="neutral", label="Tone")
                vo_lang = gr.Dropdown([("English", "en"), ("Hindi", "hi"), ("Spanish", "es"), ("French", "fr"), ("German", "de"), ("Italian", "it"), ("Portuguese", "pt"),
                                       ("Japanese", "ja"), ("Korean", "ko"), ("Chinese", "zh"), ("Arabic", "ar"), ("Russian", "ru"), ("Turkish", "tr")],
                                      value="en", label="Language of the script", info="Other languages load a second model the first time (a minute, and more graphics memory).")
                vo_btn = gr.Button("Read it in my voice", variant="primary")
                vo_stop = gr.Button("⏹ Stop", variant="stop")
                vo_status = gr.Markdown("Waiting for a script and a recording of your voice...")
                vo_audio = gr.Audio(label="Your voice-over", interactive=False)
                with gr.Accordion("Technical details", open=False):
                    vo_log = gr.Textbox(label="Full log", lines=10, max_lines=10, autoscroll=True)
                vo_run = vo_btn.click(voiceover_make, [vo_script, vo_sample, vo_tone, vo_lang], [vo_status, vo_log, vo_audio])
                vo_stop.click(stop_jobs, None, vo_status, cancels=[vo_run])

            with gr.Column(visible=False) as mode_col_dub:
                gr.Markdown("### Re-voice a video in another language\n"
                            "Translates what is said and records it with a computer voice, over the original sound. "
                            "One voice for everyone, no lip-sync. Needs internet for the voice, and a free Groq key or Ollama for the translation.")
                with gr.Row():
                    with gr.Column():
                        d_url = gr.Textbox(label="Video link or file path on this PC", info="A web link, or the full path of a video on this PC (used where it is, nothing is copied).", placeholder="https://www.youtube.com/watch?v=...")
                        if browse_ok:
                            d_browse = gr.Button("Browse for a video on this PC...", size="sm")
                            d_browse.click(browse_video, d_url, d_url)
                        d_upload = gr.File(label="...or upload a video from your computer", file_types=["video"], type="filepath")
                        d_lang = gr.Dropdown(web_args.dub_languages(), value="es", label="Dub into")
                        d_spoken = gr.Dropdown(SPOKEN_CHOICES, value="auto", label="Language spoken in the video")
                        with gr.Accordion("Voice and translation", open=False):
                            with gr.Row():
                                d_voice = gr.Dropdown(web_args.DUB_VOICE_CHOICES, value="auto", label="Voice")
                                d_tts = gr.Dropdown(web_args.DUB_PROVIDER_CHOICES, value="auto", label="Voice engine",
                                                    info="Automatic uses Edge online; Kokoro runs on this PC but only speaks English.")
                            with gr.Row():
                                d_tone = gr.Dropdown(web_args.DUB_TONE_CHOICES, value="faithful", label="Tone of the translation",
                                                     info="Faithful keeps the speaker's own tone. The others make the AI rewrite each line (funny, sarcastic...) and keep the meaning; it can change what is said, so check the saved .json before you publish.")
                                d_delivery = gr.Dropdown(web_args.DUB_DELIVERY_CHOICES, value="neutral", label="How the voice speaks",
                                                         info="Speed and pitch of the computer voice, not real emotions.")
                            d_speakers = gr.Dropdown(web_args.DUB_SPEAKER_CHOICES, value="off", label="Several people talking",
                                                     info="Gives each voice its own voice in the dub (a man and a woman get a male and a female voice). It tells them apart by pitch only, so two voices of the same pitch count as one. Runs on this PC.")
                            d_llm = _ai_provider_dropdown()
                        with gr.Accordion("Sound and subtitles", open=False):
                            d_original = gr.Dropdown(web_args.DUB_ORIGINAL_CHOICES, value="music", label="The video's own sound",
                                                     info="The first choice separates the voice from the music (needs 'pip install demucs'; about a minute per minute of video on the CPU) and removes only the voice. Without it the original is kept faintly.")
                            d_burn = gr.Checkbox(label="Burn the translated subtitles into the video", info="Slower: the video is re-encoded. The .srt file is always made.")
                            with gr.Row():
                                d_cap_size = gr.Dropdown(web_args.DUB_CAPTION_SIZE_CHOICES, value="default", label="Subtitle size",
                                                         info="Only used when the subtitles are burned in.")
                                d_cap_pos = gr.Dropdown(web_args.DUB_CAPTION_POSITION_CHOICES, value="bottom", label="Subtitle position",
                                                        info="Pick Raised if the video already has its own subtitles at the bottom.")
                        with gr.Accordion("Continue an earlier dub that stopped (optional)", open=False):
                            d_resume = gr.Dropdown(label="Continue an earlier dub that stopped (optional)", choices=[], value=None, interactive=True,
                                                   info="Pick it to finish where it stopped: the saved translation and finished voices are reused, so no AI text or voice service is called for them. The video, language and voice come from that run.")
                        d_btn = gr.Button("Dub my video", variant="primary")
                        d_stop = gr.Button("⏹ Stop", variant="stop")
                        d_status = gr.Markdown("Waiting for a video...")
                        d_video = gr.Video(label="Dubbed video", interactive=False, height=220)
                        d_srt = gr.File(label="Translated subtitles (.srt)", interactive=False, height=110)
                with gr.Accordion("Technical details", open=False):
                    d_log = gr.Textbox(label="Full log", lines=14, max_lines=14, autoscroll=True)
                d_run = d_btn.click(dub_video, [d_upload, d_url, d_lang, d_spoken, d_burn, d_tts, d_voice, d_original, d_resume, d_tone, d_delivery, d_llm, d_cap_size, d_cap_pos, d_speakers], [d_status, d_log, d_video, d_srt])
                d_stop.click(stop_jobs, None, d_status, cancels=[d_run])
                demo.load(lambda: gr.update(choices=web_args.unfinished_dubs(ROOT)), None, d_resume)

            with gr.Column(visible=False) as mode_col_recap:
                gr.Markdown("### Turn many videos into one recap\n"
                            "Pick what the videos are. It opens with a hook over fast glimpses of the best shots, then shows everything part by part "
                            "(day by day for a trip) with a title card for each, and writes a summary. Add the videos in the order you filmed them.")
                with gr.Row():
                    with gr.Column():
                        t_kind = gr.Dropdown(web_args.RECAP_KIND_CHOICES, value="trip", label="What kind of videos are these?",
                                             info="Changes the wording and the options below. Wedding, event and family recaps never look up places.")
                        t_files = gr.File(label="Your videos (in filming order)", file_count="multiple", file_types=["video"], type="filepath")
                        t_paths = gr.Textbox(label="Or use videos already on this PC (no copying)", lines=2,
                                             placeholder="One folder or file path per line, in the order you filmed them",
                                             info="Browse with the buttons below (they show when the app runs on your own PC), or type a path. One folder (or file) per line, in order. They are used where they are, so a big trip does not have to be copied into the app first. Used only when no videos are added above.")
                        if browse_ok:
                            with gr.Row():
                                t_add_folder = gr.Button("Add a day folder...", size="sm")
                                t_add_files = gr.Button("Add videos...", size="sm")
                            t_add_folder.click(add_recap_folder, t_paths, t_paths)
                            t_add_files.click(add_recap_files, t_paths, t_paths)
                        t_name = gr.Textbox(label="Trip name", placeholder="Northvale: Pinemere, Larkwater and Stonegate")
                        t_length = gr.Slider(30, web_args.MAX_RECAP_SECONDS, value=60, step=15, label="Recap length (seconds)",
                                             info="A trip: 60-120. A wedding or event film can be 10-30 minutes (600-1800). Longer recaps take longer to make.")
                        t_music = gr.File(label="Music (optional)", file_types=["audio"], type="filepath")
                        with gr.Accordion("More options: stops, note, style, editing, extras (all optional)", open=False):
                            t_stops = gr.Textbox(label="Stops (optional): one per line or comma separated, e.g. Pinemere Lake, Larkwater Lake", placeholder="Pinemere Lake, Larkwater Lake, Stonegate Canyon",
                                                 info="Use this for a one-day tour or to name the parts. Leave empty for a trip of several days: name the files or folders day1, day2...")
                            t_note = gr.Textbox(label="A note about the trip (optional)", lines=3, info="The AI only uses facts you write here and what it sees in the pictures.",
                                                placeholder="We booked a 17 hour tour from Northvale. We left at 5 am and went first to Pinemere Lake.")
                            t_hook = gr.Textbox(label="Opening line (optional)", placeholder="Woke up at 4 AM just for this view",
                                                info="Shown over the first glimpses. Empty: written from your note.")
                            t_lines = gr.Textbox(label="A line for each part (optional), one per line, in order", lines=3,
                                                 placeholder="Fry the almonds in ghee\nRoast the khoya until golden",
                                                 info="Shown under each part's title and on its shots (a recipe step, a stop's note).")
                            t_llm = _ai_provider_dropdown()
                            t_steps = gr.Textbox(label="Steps for a step-by-step video (optional)", lines=8,
                                                 placeholder="Title: Build a bird house\nHook: Done in one afternoon\nNeeds: 4 pine boards | 30 screws | wood glue\nEnd: Ready to hang!\n\n1. Cut the boards | Cut four 20 cm sides\n2. Drill the hole | 3 cm hole, 12 cm up\n3. Assemble | Glue, then 6 screws per side",
                                                 info="Fill this in for a how-to video (a recipe, DIY, workout, tutorial): it opens on the finished result and goes through the steps, each with a title and a caption. One numbered step per line as \"1. Title | caption\". Optional lines: Title, Hook, Needs (or Ingredients, Materials, Tools), End. Your videos are split into the steps in the order you filmed them, so add them in order.")
                            t_font = gr.Dropdown([("Bold poster letters (default)", "default"), ("Handwritten", "handwritten"), ("Heavy display serif", "display")], value="default",
                                                 label="Text style of the titles and labels",
                                                 info="Handwritten uses a script face for the title cards and place names. Languages it has no letters for keep the normal font.")
                            from shortsflow.ui.blocks import TRIP_TEXT_LABELS
                            t_look_ctl = template_controls(" On a recap the template and covers show over the opening and the ending.", with_shape=False,
                                                           text_labels=TRIP_TEXT_LABELS)
                            t_open_result = gr.Checkbox(value=False, label="Open with the result first",
                                                        info="The opening shots come from the LAST part (the finished dish, the summit) before the story starts.")
                            t_style = gr.Radio([("Hook and glimpses first, then the whole trip", "hype"), ("Start at the first stop", "plain")],
                                               value="hype", label="Style")
                            t_edit = gr.Dropdown(web_args.EDIT_STYLE_CHOICES, value="none", label="Auto-edit style (the director)",
                                                 info="Like on Start here: a slow push-in or pull-out on every shot, sound effects at the cuts and the style's own colour look. "
                                                      "Hype / gaming is the punchiest; Vlog is warm and gentle.")
                            with gr.Accordion("Copy the style of a reel", open=False):
                                gr.Markdown("Give a reel whose editing you like (a file, or a link: it is downloaded to this PC first). Its pace and colour are measured here "
                                            "and saved as an Auto-edit style, chosen above for you. A close match in rhythm and look, **not a copy**: captions, music and footage are not reused. "
                                            "Note: a clearly cold or dark reel gives a cold or dark colour look, so set the Colour filter below to None if you want your footage's own colours.")
                                t_like = gr.Textbox(label="Make the whole recap like this reel (a link or a path on this PC)", max_lines=1,
                                                    info="Reads the reel's pace, shape, text layout (day labels over the shots, headline, ending), font and length and sets them for this recap, up to 1 minute. "
                                                         "To read the text it needs a picture reader: with a Gemini key the reel's frames are sent to Google, or run Ollama with a vision model locally. Your own colours are kept.")
                                t_ref_file = gr.File(label="Reference reel (upload)", file_types=["video"], type="filepath")
                                t_ref_path = gr.Textbox(label="Or a link (YouTube, Instagram, TikTok, any public video link) or the path of a video on this PC", max_lines=1)
                                t_ref_name = gr.Textbox(label="Style name", placeholder="like-that-reel", max_lines=1)
                                t_ref_btn = gr.Button("Copy this style", variant="secondary")
                                t_ref_msg = gr.Markdown("")
                            t_edit_strength = gr.Radio(web_args.EDIT_STRENGTH_CHOICES, value="medium", label="How much editing",
                                                       info="Subtle keeps it quiet; Hyped uses everything.")
                            t_grade = gr.Dropdown(web_args.RECAP_GRADE_CHOICES, value="default", label="Colour filter",
                                                  info="Automatic gives the cinematic look when the footage suits it and none otherwise. Pick one to force a look, or None to leave the colours as filmed.")
                            t_trans = gr.Dropdown(web_args.TRANSITION_CHOICES, value="auto", label="Transitions between shots",
                                                  info="Instead of plain cuts: a fast zoom punch, a whip pan, a white flash, a glitch, or a mix. How long they last follows 'How much editing'.")
                            t_look_fx = gr.Dropdown(web_args.SUBJECT_LOOK_CHOICES, value="auto", visible=False, label="Subject cut-out look",
                                                    info="Only for 'Subject cut-out': a bright outline can build up round the person before the background changes. Auto is plain (no outline) for now; the outline looks are experimental.")
                            t_look_color = gr.Dropdown(web_args.SUBJECT_COLOR_CHOICES, value="auto", visible=False, label="Outline colour",
                                                       info="Auto is white. You can also type a colour like #ffcc00 in the CLI (--subject_color).")
                            t_subject_max = gr.Number(value=2, minimum=0, maximum=6, precision=0, label="Most subject cut-outs",
                                                      info="Only where one person is alone in the shot; the other cuts use the other transitions.")
                            t_clean = gr.Checkbox(value=False, label="Clean up the sound (noise, volume)",
                                                  info="Only matters when the clips' own sound is in the recap (no music, or 'keep the original sound' ticked).")
                            t_sample = gr.Dropdown(web_args.RECAP_SAMPLE_CHOICES, value="auto", label="How many of your videos to look at",
                                                   info="With hundreds of videos, looking at all of them means reading every file once. Sampling picks videos spread evenly over each folder.")
                            t_look = gr.Checkbox(value=False, label="Look at the pictures too (better captions, fixes sideways clips; slower)",
                                                 info="Uses Gemini if you have a key (small frames are sent to Google), otherwise a local vision model if installed. Off = nothing leaves your PC for this.")
                            t_enhance = gr.Checkbox(value=False, label="Auto-enhance the video (like an editor: brightness, colour, sharpness)",
                                                    info="Each video is measured and corrected only where needed: dark clips lifted, a colour cast reduced, dull clips given a little colour. Done on your PC; it cannot add detail that is not there.")
                            t_both = gr.Checkbox(value=False, label="Make a portrait AND a landscape version",
                                                 info="Portrait uses your vertical clips, landscape your wide clips, so nothing is cropped small.")
                            t_places = gr.Checkbox(value=True, label="Name the places from the videos' GPS",
                                                   info="Sends the rounded GPS position (about 100 m) to the free OpenStreetMap service and shows tourist-place names. Untick to keep it all on your PC.")
                            t_keep = gr.Checkbox(value=False, label="Keep the original sound under the music (vows, speeches, laughter)",
                                                 info="Off = the song alone carries the edit. Only matters when you add music.")
                            t_reuse = gr.Dropdown(label="Reuse an earlier recap (optional)", choices=[], interactive=True, value=None,
                                                  info="Picture descriptions and place names are reused, and its videos too if you add none above.")
                            t_drive = gr.Textbox(label="Upload to a Google Drive folder (optional)", placeholder="https://drive.google.com/drive/folders/...",
                                                 info="Needs a one-time Google sign-in; see the top of engine/drive_upload.py.")
                        t_review = gr.Checkbox(label="Let me review the shots first", value=False,
                                               info="Picks the shots, then stops: you see the shot for each day with a preview, can swap it for an alternative, trim it or drop it, and only then it is rendered.")
                        t_btn = gr.Button("🧳 Make my recap", variant="primary")
                        t_stop = gr.Button("⏹ Stop", variant="stop")
                        t_status = gr.Markdown("Waiting for your videos...")
                        t_video = gr.Video(label="Your recap", interactive=False, height=220)
                        t_md = gr.File(label="Itinerary (.md) and all versions", file_count="multiple", interactive=False, height=110)
                with gr.Accordion("Technical details", open=False):
                    t_log = gr.Textbox(label="Full log", lines=14, max_lines=14, autoscroll=True)
                t_plan = gr.State(None)

                @gr.render(inputs=t_plan)
                def show_recap_plan(plan):
                    """Before rendering: each day's picked shot with a preview, alternatives, trim boxes and a keep box."""
                    if not plan or not plan.get("days"):
                        return
                    gr.Markdown("### Review the shots\nNothing is rendered yet. Watch each shot, pick another one if you like, trim it or untick it to drop it, then render.")
                    keeps, choices, t0s, t1s = [], [], [], []
                    for row in plan["days"]:
                        for mi, m in enumerate(row["moments"], 1):
                            tag = f"d{row['day']}m{mi}"
                            with gr.Group():
                                title = f"Day {row['day']}" + (f" · {m.get('place') or row['place']}" if (m.get("place") or row["place"]) else "") + (f" · shot {mi}" if len(row["moments"]) > 1 else "")
                                keep = gr.Checkbox(value=True, label=title, interactive=True)
                                with gr.Row(equal_height=False):
                                    with gr.Column(scale=2, min_width=220):
                                        vid = gr.Video(value=m.get("preview"), height=230, interactive=False, show_label=False)
                                    with gr.Column(scale=3, min_width=280):
                                        with gr.Row():
                                            t0 = gr.Number(value=m["start"], label="Start (seconds in the video)", precision=1, minimum=0, interactive=True)
                                            t1 = gr.Number(value=m["end"], label="End (seconds)", precision=1, minimum=0, interactive=True)
                                        upd = gr.Button("▶ Update the preview for these times", size="sm")
                                        upd.click(recap_preview_handler(plan["session"], m, tag, plan["framing"], plan["aspect"]), [t0, t1], vid)
                                        opts = [("This shot (as picked)", "current")] + [(f"Alternative {i}", str(i)) for i, a in enumerate(row["alternatives"], 1)]
                                        choice = gr.Radio(opts, value="current", label="Use", interactive=True)
                                        if row["alternatives"]:
                                            with gr.Row():
                                                for i, a in enumerate(row["alternatives"], 1):
                                                    gr.Video(value=a.get("preview"), height=130, interactive=False, label=f"Alternative {i}")
                            keeps.append(keep)
                            choices.append(choice)
                            t0s.append(t0)
                            t1s.append(t1)
                    dismiss = gr.Button("Discard this plan", size="sm")
                    dismiss.click(dismiss_recap_plan_handler(plan["session"]), None, t_plan)
                    local = gr.Markdown("")
                    go = gr.Button("Render these shots", variant="primary")
                    go.click(render_recap_plan_handler(plan["session"]), [*keeps, *choices, *t0s, *t1s], [t_status, t_log, t_video, t_md, local]).then(lambda: None, None, t_plan)

                t_run = t_btn.click(trip_recap, [t_files, t_name, t_stops, t_note, t_hook, t_length, t_style, t_music, t_reuse, t_drive, t_look, t_both, t_places, t_enhance, t_kind, t_keep, t_grade, t_edit, t_edit_strength, t_clean, t_sample, t_trans, t_look_fx, t_look_color, t_subject_max, t_lines, t_open_result, t_llm, t_steps, t_font, *t_look_ctl, t_paths, t_like, t_review],
                                    [t_status, t_log, t_video, t_md])
                t_run.then(load_recap_plan, None, t_plan)
                demo.load(load_recap_plan, None, t_plan)
                t_kind.change(recap_kind_changed, t_kind, [t_name, t_stops, t_note, t_places, t_keep])
                t_stop.click(stop_jobs, None, t_status, cancels=[t_run])
                demo.load(lambda: reusable_update('trip'), None, t_reuse)
                t_ref_btn.click(lambda f, p, n: copy_reel_style(f, p, n, "HORMOZI"), [t_ref_file, t_ref_path, t_ref_name], [t_ref_msg, t_edit])
                # templates saved or cloned since the app started (a new page load picks them up in every Auto-edit list)
                demo.load(lambda: (gr.update(choices=web_args.edit_style_choices()),) * 2, None, [t_edit, clip_edit])

            with gr.Column(visible=False) as mode_col_reel:
                from engine.photo_reel_types import type_labels
                gr.Markdown("### Make a reel from your photos\n"
                            "Pick a type: it chooses the order, how long each photo stays, the captions, the title and the look. "
                            "Blurry and duplicate photos are skipped. Works with no account or key.")
                with gr.Row():
                    with gr.Column():
                        p_files = gr.File(label="Your photos (3 or more)", file_count="multiple", file_types=["image"], type="filepath")
                        p_folder = gr.Textbox(label="Or use a photo folder already on this PC (no copying)", max_lines=1,
                                              placeholder="The folder's full path",
                                              info="Used where it is, in file-name order. Only used when no photos are added above.")
                        if browse_ok:
                            p_browse = gr.Button("Choose a photo folder on this PC...", size="sm")
                            p_browse.click(browse_photo_folder, p_folder, p_folder)
                        p_type = gr.Dropdown(type_labels(), value="memories", label="Reel type",
                                             info="Travel recap and Memories follow the photo dates; Countdown and Product follow the order you add them.")
                        p_name = gr.Textbox(label="Title or name (optional)", placeholder="Lisbon, Mia, the new bottle...")
                        p_texts = gr.Textbox(label="Your own words for the photos (optional)", lines=3,
                                             placeholder="One line per photo, in order. Leave empty for automatic captions.")
                        p_music = gr.File(label="Music (optional, otherwise a built-in track)", file_types=["audio"], type="filepath")
                        p_len = gr.Slider(10, 60, value=24, step=2, label="Length (seconds)")
                        p_btn = gr.Button("📸 Make my reel", variant="primary")
                        p_stop = gr.Button("⏹ Stop", variant="stop")
                        p_status = gr.Markdown("Waiting for photos...")
                        p_video = gr.Video(label="Your reel", interactive=False, height=220)
                with gr.Accordion("Technical details", open=False):
                    p_log = gr.Textbox(label="Full log", lines=14, max_lines=14, autoscroll=True)
                p_run = p_btn.click(photo_reel, [p_files, p_type, p_name, p_texts, p_music, p_len, p_folder], [p_status, p_log, p_video])
                p_stop.click(stop_jobs, None, p_status, cancels=[p_run])

            with gr.Column(visible=False) as mode_col_idea:
                with gr.Row():
                    with gr.Column():
                        mode = gr.Dropdown(GENERATE_MODES, value="FACTS", label="Mode")
                        category = gr.Textbox(label="Topic / category", placeholder="space mysteries")
                        prompt = gr.Textbox(label="Prompt (optional)", lines=2,
                                            placeholder="Explain how black holes bend light")
                        script = gr.Textbox(label="Your own script (optional, skips the LLM)", lines=4)
                        with gr.Row():
                            vibe = gr.Dropdown(VIBES, value="suspense", label="Music vibe")
                            voice = gr.Textbox(label="Voice (optional)", placeholder="en-US-GuyNeural")
                        gen_settings = _render_settings()
                        gen_btn = gr.Button("Generate short", variant="primary")
                        gen_stop = gr.Button("⏹ Stop", variant="stop")
                        gen_videos = gr.Files(label="Rendered video", height=110)
                        with gr.Accordion("Log", open=True):
                            gen_log = gr.Textbox(label="Log", lines=10, max_lines=10, autoscroll=True)
                gen_run = gen_btn.click(
                    generate_short,
                    [mode, category, prompt, script, vibe, voice, *gen_settings],
                    [gen_log, gen_videos],
                )
                gen_stop.click(stop_jobs, None, gen_log, cancels=[gen_run])

            with gr.Column(visible=False) as mode_col_case:
                gr.Markdown("### Make an explainer video from a topic and sources\n"
                            "Type the topic and paste up to three links (or notes). The script is written from the sources only, so it holds nothing they do not. "
                            "You get a landscape and a portrait video with narration, scenes, captions and music. Takes about 15 to 30 minutes.")
                with gr.Row():
                    with gr.Column():
                        c_topic = gr.Textbox(label="Topic", placeholder="What the video explains, in a short title")
                        c_sources = gr.Textbox(label="Sources (up to three, one per line: a web link, a PDF or YouTube link, a document, audio or video file path, or notes)", lines=4,
                                               placeholder="https://example.com/article\nhttps://example.com/another",
                                               info="Without a source the video is marked UNVERIFIED. The text of the sources goes to your AI text provider.")
                        c_template = gr.Dropdown(web_args.CASE_TEMPLATE_CHOICES, value="case", label="Sections",
                                                 info="The kind of video. Story: a narrated tale with drawn characters; tick only 9:16 (the other shapes are untested), and give a source "
                                                      "that tells the episode. The Look and Background choices do not change a story.")
                        c_layouts = gr.Dropdown(["auto", "template"], value="auto", label="Layouts",
                                                info="auto: the model picks the best layout for each section (timeline, flow, counters, checklist, compare, chart, quote). template: the sections' own.")
                        c_theme = gr.Dropdown(list(web_args.CASE_THEME_LABELS.values()), value=web_args.CASE_THEME_LABELS["dark"], label="Look")
                        c_transition = gr.Dropdown([("Big section number", "number"), ("Fade", "fade"), ("Slide", "slide"), ("Zoom", "zoom"), ("Wipe", "wipe"), ("Cut", "cut")],
                                                   value="number", label="Transition between sections",
                                                   info="To compare: render once, then pick another here, choose the run under 'Or redo an earlier run', tick Quick draft and press Make (about a minute: the script and voice are reused).")
                        c_narrator = gr.Radio([("Standard voice", "standard"), ("Expressive: the local voice server", "voice_server")], value="standard",
                                              label="Narrator",
                                              info="Expressive speaks each section in its mood (tense, excited, serious...) in the presenter's voice, with the Chatterbox "
                                                   "voice server on this PC. Install and start it on the Voice-over card first; it uses the GPU while it speaks. "
                                                   "If it is not running, the standard voice is used.")
                        with gr.Accordion("Narrate in your own voice (with the expressive narrator)", open=False):
                            gr.Markdown("Give 10-30 seconds of clean speech; the voice server copies it for the whole narration. It stays on this PC. "
                                        "**Only your own voice, or the voice of someone who agreed.**")
                            c_voice_sample = gr.Audio(sources=["upload", "microphone"], type="filepath", label="Your voice (10-30 s)")
                            c_voice_consent = gr.Checkbox(False, label="This is my voice, or the person agreed to it")
                        from engine import avatars as _avatars
                        with gr.Row(equal_height=False):
                            c_avatar = gr.Dropdown(_avatars.choices(ROOT), value="off", label="Presenter", scale=3,
                                                   info="A drawn host (a person, a cat, a dog or a robot) in the corner who talks with the narration. Make your own on the Presenters card.")
                            c_avatar_pic = gr.Image(None, label="Chosen presenter", height=170, width=145, interactive=False, show_label=False,
                                                    visible=False, scale=1)
                        c_avatar_voice = gr.Audio(None, label="Its voice", interactive=False, visible=False)
                        c_avatar.change(lambda n: gr.update(value=_avatars.thumbnail(n, ROOT), visible=bool(_avatars.thumbnail(n, ROOT))), [c_avatar], c_avatar_pic)
                        c_avatar.change(lambda n: (lambda a: gr.update(value=a, visible=bool(a)))(presenter_voice_sample(n)), [c_avatar], c_avatar_voice)
                        c_formats = gr.CheckboxGroup(["16:9", "9:16"], value=["16:9", "9:16"], label="Shapes",
                                                     info="16:9 for YouTube and LinkedIn, 9:16 for Reels and Shorts. Each shape takes its own render time.")
                        c_bg = gr.Dropdown(list(web_args.CASE_BACKGROUNDS), value="Stock video", label="Behind the scenes",
                                           info="Stock video and photos are found from the topic (needs a free Pexels key in .env). Style only uses the look's own moving background.")
                        c_bgfile = gr.File(label="Your own background (used when 'My own image or video' is chosen)", file_types=["image", "video"], type="filepath")
                        c_nomanim = gr.Checkbox(False, label="No animation (faster)")
                        c_draft = gr.Checkbox(False, label="Quick draft first (small and fast, about a minute with a finished run)",
                                              info="Judge the look, pictures and pacing before the full render. A draft makes no new animations.")
                        c_resume = gr.Dropdown(["(a new video)"] + [label for label, _ in web_args.list_case_sessions(ROOT)], value="(a new video)",
                                               label="Or redo an earlier run with a new look",
                                               info="Keeps its script, voice and animations, so there is no new voice to pay for. Pick a look, background or shape above.")
                        c_plan = gr.Button("📝 Write the script first, so I can review it", variant="secondary")
                        c_btn = gr.Button("🧾 Make my video", variant="primary")
                        c_stop = gr.Button("⏹ Stop", variant="stop")
                        c_status = gr.Markdown("Waiting for a topic...")
                        c_video = gr.Files(label="Your videos", height=110)
                with gr.Accordion("Review the script", open=True):
                    c_script = gr.Textbox(label="The script (edit it, then render)", lines=18, max_lines=30,
                                          info="One block per section: its heading and scene in [brackets], the stock-footage words (separate with ;), the narration, and the labels shown on screen. Delete a whole block to drop that section.")
                    c_session = gr.State("")
                    c_render = gr.Button("🎬 Render this script", variant="primary")
                with gr.Accordion("Technical details", open=False):
                    c_log = gr.Textbox(label="Full log", lines=14, max_lines=14, autoscroll=True)
                c_run = c_btn.click(case_video_ui, [c_topic, c_sources, c_template, c_theme, c_formats, c_nomanim, c_bg, c_bgfile, c_resume, c_draft, c_layouts, c_avatar, c_transition, c_narrator, c_voice_sample, c_voice_consent], [c_status, c_log, c_video])
                c_plan_run = c_plan.click(case_plan, [c_topic, c_sources, c_template], [c_status, c_log, c_script, c_session])
                c_render_run = c_render.click(case_render_script, [c_script, c_session, c_theme, c_formats, c_nomanim, c_bg, c_bgfile, c_draft, c_avatar, c_transition, c_narrator],
                                              [c_status, c_log, c_video])
                c_stop.click(stop_jobs, None, c_status, cancels=[c_run, c_plan_run, c_render_run])

        with gr.Column(visible=False) as mode_col_settings:
            from engine.publish import PLATFORMS as _PLATFORMS
            from shortsflow import settings as _settings
            from shortsflow import schedule as _schedule
            _rows = _settings.key_rows(ENV_PATH)
            gr.Markdown("### Keys\nA key is saved in this PC's `.env` file, used from the next run, and only its last four characters are ever shown here. "
                        "Most things work without any key.")
            s_table = gr.Markdown(_settings.rows_markdown(_rows))
            with gr.Row():
                s_name = gr.Dropdown(_settings.choices(_rows), label="Which key", value=None, scale=2)
                s_value = gr.Textbox(label="The key (or profile name)", type="password", placeholder="paste it here", scale=3,
                                     interactive=not _remote())
            with gr.Row():
                s_save = gr.Button("Save key", variant="primary", interactive=not _remote())
                s_remove = gr.Button("Remove key", interactive=not _remote())
            s_msg = gr.Markdown(REMOTE_KEYS_MESSAGE if _remote() else "")
            gr.Markdown("### Uploads\nPublishing goes through [Upload-Post](https://upload-post.com): you connect YouTube, TikTok, Instagram and the rest there once, "
                        "add its key and profile name above, and choose the platforms here. **The video and its title leave this PC when you publish.** "
                        "Tall videos go to TikTok, Instagram, Pinterest and Threads, wide ones to LinkedIn, Facebook and X, and YouTube gets both.")
            _prefs = _settings.load_prefs(ROOT)
            s_platforms = gr.CheckboxGroup(platform_choices(), value=_prefs["platforms"], label="Default places to publish to")
            s_yt_privacy = gr.Radio(list(_settings.PRIVACY), value=_prefs["youtube_privacy"], label="A direct YouTube upload is",
                                    info="Private is the safe start. A new Google app may be limited to private until Google reviews it.")
            s_auto = gr.Checkbox(_prefs["auto_publish"], label="Publish automatically when a run finishes (clips and case videos)",
                                 info="Off by default. A run is never published twice to the same place unless you ask for it below.")
            with gr.Accordion("Connect YouTube directly (your own channel, no third party)", open=False):
                gr.Markdown("Videos go **straight from this PC to your channel** through your own Google app, so nothing passes through another service. "
                            "One-time setup: in [Google Cloud Console](https://console.cloud.google.com) make a project, enable **YouTube Data API v3**, "
                            "set up the OAuth consent screen (add your own Google account as a test user), create an **OAuth client ID of type Desktop app**, "
                            "and download its JSON. Then: choose the file below, **Save client file**, and **Connect YouTube** (your browser opens for the sign-in). "
                            "The sign-in is kept in `token.json` on this PC. Google's daily quota allows only a few uploads a day, and while the app is in "
                            "Testing mode the sign-in expires after about a week (connect again).")
                s_yt_account = gr.Dropdown(["1", "2", "3", "4"], value=_prefs["youtube_account"], label="Channel slot",
                                           info="Slot 1 uses client_secrets.json and token.json, slot 2 uses client_secrets_2.json and token_2.json, and so on.")
                s_yt_status = gr.Markdown(_settings.youtube_status_markdown(ROOT, _prefs["youtube_account"]))
                s_yt_file = gr.File(label="Google client file (the downloaded JSON)", file_types=[".json"], type="filepath", interactive=not _remote())
                with gr.Row():
                    s_yt_save = gr.Button("Save client file", interactive=not _remote())
                    s_yt_connect = gr.Button("Connect YouTube (opens your browser)", variant="primary", interactive=not _remote())
                    s_yt_disconnect = gr.Button("Disconnect", interactive=not _remote())
                s_yt_msg = gr.Markdown(REMOTE_KEYS_MESSAGE if _remote() else "")
                s_yt_account.change(youtube_view, [s_yt_account], s_yt_status)
                s_yt_save.click(youtube_save_file, [s_yt_account, s_yt_file], [s_yt_msg, s_yt_status])
                s_yt_connect.click(youtube_connect, [s_yt_account], [s_yt_msg, s_yt_status])
                s_yt_disconnect.click(youtube_disconnect, [s_yt_account], [s_yt_msg, s_yt_status])
            s_save_up = gr.Button("Save upload settings")
            s_up_msg = gr.Markdown("")
            gr.Markdown("To publish a video, use the **Publish videos** card: pick any finished video, edit its title, and choose where it goes.")
            s_save.click(settings_save_key, [s_name, s_value], [s_msg, s_table, s_name, s_value])
            s_remove.click(settings_remove_key, [s_name], [s_msg, s_table, s_name])
            s_save_up.click(settings_save_uploads, [s_auto, s_platforms, s_yt_privacy, s_yt_account], s_up_msg)
        with gr.Column(visible=False) as mode_col_presenter:
            from engine import avatars as _av
            gr.Markdown("### Presenters\nA drawn host who talks with the narration of a case explainer: a person (any look), a cat, a dog or a robot. "
                        "Start from a ready-made one, change the parts, press **Preview**, then **Save** it under a name.")
            with gr.Row():
                pr_start = gr.Dropdown([c for c in _av.choices(ROOT) if c[1] != "off"], value="alex", label="Start from", scale=3)
                pr_kind = gr.Radio(list(PRESENTER_KINDS), value="Person", label="Kind", scale=3)
                pr_name = gr.Textbox(label="Name on the card", value="Alex", scale=2)
            with gr.Row(equal_height=False):
                with gr.Column(scale=3):
                    with gr.Row():
                        pr_skin = gr.ColorPicker("#f1c3a0", label="Skin, fur or body colour")
                        pr_eyes = gr.ColorPicker("#3b6fd8", label="Eyes (the robot: its eye light)")
                    with gr.Group(visible=True) as pr_person:
                        with gr.Row():
                            pr_tone = gr.Dropdown(list(_av.SKIN_TONES), value=None, label="Quick skin tone")
                            pr_hair = gr.Dropdown(list(_av.HAIR), value="short", label="Hair")
                            pr_hair_color = gr.ColorPicker("#2b1d15", label="Hair colour")
                        with gr.Row():
                            pr_beard = gr.Dropdown(list(_av.BEARD), value="none", label="Beard")
                            pr_glasses = gr.Dropdown(list(_av.GLASSES), value="none", label="Glasses")
                            pr_lashes = gr.Checkbox(False, label="Eyelashes")
                        with gr.Row():
                            pr_lips = gr.ColorPicker("#b0505a", label="Lips")
                            pr_outfit = gr.ColorPicker("#ff8a3d", label="Top")
                    with gr.Group(visible=False) as pr_animal:
                        with gr.Row():
                            pr_pattern = gr.Dropdown(list(_av.PATTERN), value="plain", label="Pattern")
                            pr_fur_light = gr.ColorPicker("#fff4e8", label="Muzzle and chest")
                    with gr.Row(equal_height=False):
                        pr_voice = gr.Dropdown(_av.voice_choices(), value="en-US-AndrewMultilingualNeural", label="Voice", scale=3,
                                               info="The narration of a video with this presenter uses this voice (the free Edge voice; with ElevenLabs credits, its voice of the same kind).")
                        pr_voice_play = gr.Audio(None, label="Listen", interactive=False, scale=2)
                    pr_voice.change(lambda v: _av.voice_sample(v, os.path.join(ROOT, "sessions", "presenter_previews"))[0] if v else None, [pr_voice], pr_voice_play)
                    with gr.Accordion("Make it look like someone (from a photo)", open=False):
                        gr.Markdown("A vision model reads the photo and fills in skin tone, hair, eyes, beard and glasses; you can change anything after. "
                                    "**Only use your own face, or the face of someone who agreed.** With *this PC* the photo stays here (needs a local "
                                    "vision model such as `ollama pull gemma3:12b`); with *Gemini* the photo is sent to Google.")
                        pr_photo = gr.Image(type="filepath", label="A clear, front-facing photo", height=220)
                        pr_use = gr.Radio(["This PC (the photo stays here)", "Gemini (the photo is sent to Google)"], value="This PC (the photo stays here)", label="Read it with")
                        pr_consent = gr.Checkbox(False, label="This is my face, or the person agreed to it")
                        pr_suggest = gr.Button("Suggest from the photo")
                with gr.Column(scale=2):
                    pr_pic = gr.Image(_av.thumbnail("alex", ROOT), label="Starting from", height=200, interactive=False)
                    pr_video = gr.Video(label="Preview (in its voice)", interactive=False, height=400, autoplay=True)
                    pr_preview = gr.Button("Preview", variant="primary")
                    with gr.Row():
                        pr_save_name = gr.Textbox(label="Save as", placeholder="my_host", scale=2)
                        pr_save = gr.Button("Save", scale=1)
                    pr_msg = gr.Markdown("")
            with gr.Accordion("Realistic: your photo talks (optional add-on)", open=False):
                from engine import talking_head as _th
                gr.Markdown("A real face from a photo talks with the narration, made on this PC with SadTalker. It is an add-on: about **5 GB** to install "
                            "(an NVIDIA GPU is needed) and a few GPU minutes per video. The photo and the voice stay on this PC. "
                            "**Only use your own face, or the face of someone who agreed:** a talking face of another person can be used to fake them.")
                rp_status = gr.Markdown(_th.status()[1])
                with gr.Accordion("Install the add-on", open=False):
                    rp_install = gr.Button("Install now (about 5 GB, takes a while)")
                    rp_log = gr.Textbox(label="Install log", lines=8, max_lines=8, autoscroll=True)
                with gr.Row(equal_height=False):
                    with gr.Column():
                        rp_photo = gr.Image(type="filepath", label="A clear, front-facing photo (face and shoulders)", height=260)
                        rp_consent = gr.Checkbox(False, label="This is my face, or the person agreed to it")
                        rp_voice = gr.Dropdown(_av.voice_choices(), value="en-US-AndrewMultilingualNeural", label="Voice")
                        with gr.Row():
                            rp_name = gr.Textbox(label="Save as", placeholder="me", scale=2)
                            rp_save = gr.Button("Save", scale=1)
                    with gr.Column():
                        rp_video = gr.Video(label="Preview", interactive=False, height=300)
                        rp_preview = gr.Button("Preview (the photo says one sentence)")
                rp_msg = gr.Markdown("")
            pr_fields = [pr_kind, pr_name, pr_skin, pr_hair, pr_hair_color, pr_eyes, pr_beard, pr_glasses, pr_lashes, pr_lips, pr_outfit, pr_pattern, pr_fur_light, pr_voice]
            pr_start.change(presenter_start_from, [pr_start], pr_fields + [pr_person, pr_animal])
            pr_start.change(lambda n: _av.thumbnail(n, ROOT), [pr_start], pr_pic)
            pr_kind.change(presenter_kind_view, [pr_kind], [pr_person, pr_animal])
            pr_tone.change(lambda t: _av.SKIN_TONES.get(t, gr.update()) if t else gr.update(), [pr_tone], pr_skin)
            pr_preview.click(presenter_preview, pr_fields, [pr_video, pr_msg])
            pr_save.click(presenter_save, [pr_save_name] + pr_fields, [pr_msg, c_avatar, pr_start])
            pr_suggest.click(presenter_from_photo, [pr_photo, pr_use, pr_consent] + pr_fields, [pr_msg] + pr_fields)
            rp_install.click(real_presenter_install, None, [rp_log, rp_status])
            rp_preview.click(real_presenter_preview, [rp_photo, rp_consent], [rp_video, rp_msg])
            rp_save.click(real_presenter_save, [rp_name, rp_photo, rp_consent, rp_voice], [rp_msg, c_avatar, pr_start])
        with gr.Column(visible=False) as mode_col_publish:
            gr.Markdown("### Publish a video\nPick any video you have made (every format of every kind of run), check its title and description, and choose where it goes. "
                        "**The video and its title leave this PC when you publish.** Keys and your YouTube sign-in are in the Settings card.")
            with gr.Row():
                p_shape = gr.Radio(list(SHAPE_LABELS), value="All formats", label="Show", scale=4)
                p_refresh = gr.Button("Refresh the list", scale=1)
            p_video = gr.Dropdown(label="Video (newest first)", choices=[], value=None, filterable=True)
            with gr.Row(equal_height=False):
                p_player = gr.Video(label="Preview", interactive=False, height=380)
                with gr.Column():
                    p_title = gr.Textbox(label="Title", placeholder="the title shown on the platform")
                    p_desc = gr.Textbox(label="Description", lines=5)
                    p_tags = gr.Textbox(label="Tags (separated by commas)")
            with gr.Accordion("Or use a video from this PC", open=False):
                p_upload = gr.File(label="A video file (it is used instead of the one chosen above)", file_types=[".mp4", ".mov", ".mkv", ".webm"], type="filepath")
            p_where = gr.CheckboxGroup(platform_choices(), value=_prefs["platforms"], label="Publish to")
            with gr.Row():
                p_privacy = gr.Radio(list(_settings.PRIVACY), value=_prefs["youtube_privacy"], label="A direct YouTube upload is", scale=3)
                p_account = gr.Dropdown(["1", "2", "3", "4"], value=_prefs["youtube_account"], label="YouTube channel slot", scale=1)
            p_again = gr.Checkbox(False, label="Publish again even if this video was already published there")
            with gr.Row():
                p_preview = gr.Button("Preview (sends nothing)")
                p_go = gr.Button("Publish now", variant="primary")
            p_msg = gr.Markdown("")
            gr.Markdown("### Or publish later\nType a time such as `2026-11-22 09:00`, `09:00` or `in 2h`. The app has to be open at that time (a missed one is sent the next time it runs). "
                        "**The video and its title leave this PC when the job is sent.**")
            with gr.Row():
                p_when = gr.Textbox(label="Post at (your PC's time)", placeholder="2026-11-22 09:00", scale=3)
                p_sched = gr.Button("Schedule it", scale=1)
            p_queue = gr.Markdown(_schedule.markdown(ROOT))
            with gr.Row():
                p_cancel_id = gr.Textbox(label="Cancel a waiting job (its id)", scale=3)
                p_cancel = gr.Button("Cancel it", scale=1)
            p_sched_msg = gr.Markdown("")
            p_sched.click(publisher_schedule, [p_video, p_upload, p_title, p_desc, p_tags, p_where, p_privacy, p_account, p_when], [p_sched_msg, p_queue])
            p_cancel.click(schedule_cancel, [p_cancel_id], [p_sched_msg, p_queue])
            p_shape.change(publisher_choices, [p_shape], p_video)
            p_refresh.click(publisher_choices, [p_shape], p_video)
            p_video.change(publisher_pick, [p_video], [p_player, p_title, p_desc, p_tags])
            p_preview.click(lambda *a: publisher_publish(*a, True), [p_video, p_upload, p_title, p_desc, p_tags, p_where, p_privacy, p_account, p_again], p_msg)
            p_go.click(lambda *a: publisher_publish(*a, False), [p_video, p_upload, p_title, p_desc, p_tags, p_where, p_privacy, p_account, p_again], p_msg)
            demo.load(publisher_choices, [p_shape], p_video)
        gr.Markdown("API keys are read from `.env` (`GEMINI_API_KEY`, `PEXELS_API_KEY`, ...). "
                    "See `env.example`. Your video files stay on this PC. Only what you switch on goes out: transcript text to an AI text provider when a key is set, "
                    "small frames to Gemini for `--visual_context` when a key is set, text to the voice service in the dub and idea-to-video modes, "
                    "stock-footage search words to Pexels, place names looked up on OpenStreetMap in trip recaps (turn it off with `--recap_no_geocode`), and any upload you ask for.")
        mode_cols = [mode_col_shorts, mode_col_clip, mode_col_dub, mode_col_recap, mode_col_reel, mode_col_idea, mode_col_case, mode_col_publish, mode_col_settings, mode_col_presenter, mode_col_voiceover]
        mode_card.change(pick_mode, mode_card, [*mode_cols, q_mode])
    return demo


def main(argv=None):
    parser = argparse.ArgumentParser(description="ShortsFlow AI Studio WebUI")
    parser.add_argument("--host", default=os.getenv("WEBUI_HOST", "127.0.0.1"))
    parser.add_argument("--port", type=int, default=int(os.getenv("WEBUI_PORT", "7860")))
    parser.add_argument("--share", action="store_true", help="Create a public gradio.live link (to use the app from a phone on another network). Protected by a password.")
    parser.add_argument("--auth", metavar="USER:PASSWORD", help="Require a login. Generated automatically for --share or a non-local --host.")
    parser.add_argument("--open", action="store_true", help="Open the page in your browser once it is ready.")
    cli = parser.parse_args(argv)

    try:
        from dotenv import load_dotenv
        load_dotenv(os.path.join(ROOT, ".env"))
    except ImportError:
        pass
    try:  # the pipeline starts `ffmpeg` by name; make the bundled one visible when the PC has none
        from shortsflow.ffmpeg_path import ensure_ffmpeg_on_path
        ensure_ffmpeg_on_path(ROOT)
    except Exception:
        pass

    if cli.share or not web_args.is_local_host(cli.host):
        os.environ["SHORTSFLOW_REMOTE"] = "1"      # other devices can open the app: no Browse dialogs, no paths on this PC
    creds = web_args.resolve_auth(cli.auth, cli.share, cli.host)
    if creds and not cli.auth:
        print(f"[Login] username: {creds[0]}   password: {creds[1]}   (new on every start; use --auth user:pass to choose your own)", flush=True)
    from shortsflow import schedule
    schedule.start_background(ROOT, ENV_PATH)       # sends scheduled videos when their time comes, while the app is open
    build_ui().queue(default_concurrency_limit=1).launch(
        server_name=cli.host, server_port=cli.port, share=cli.share, inbrowser=cli.open,
        **({"auth": creds} if creds else {}), **_launch_theme(), **_favicon()
    )


if __name__ == "__main__":
    main()
