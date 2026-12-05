"""Render the README chart from measured Coffee Chat benchmark attempts."""

import argparse
import json
from pathlib import Path

from comparison import ATTEMPTS, HERE, load_attempts, summarize


ACCENT = "#aa5038"
INK = "#272522"
MUTED = "#736a63"


def save_chart(fig, output, *, dpi=170):
    if output.suffix != ".svg":
        fig.savefig(output, dpi=dpi, facecolor=fig.get_facecolor())
        return
    import matplotlib

    with matplotlib.rc_context({"svg.hashsalt": "coffee-chat-eval", "svg.fonttype": "none"}):
        fig.savefig(output, facecolor=fig.get_facecolor(), metadata={"Date": None})
    svg = output.read_text(encoding="utf-8")
    output.write_text("\n".join(line.rstrip() for line in svg.splitlines()) + "\n", encoding="utf-8")


def best_so_far(attempts, values, prefer):
    best = values[0]
    for attempt, value in zip(attempts, values):
        if attempt["decision"] in ("accepted", "baseline"):
            best = prefer(best, value)
        yield best


def draw(attempts, rows, output):
    import matplotlib

    matplotlib.use("Agg")
    from matplotlib import pyplot as plt
    from matplotlib.lines import Line2D
    from matplotlib.ticker import MaxNLocator

    numbers = [record["attempt"] for record in attempts]
    limits = attempts[0]["benchmark"]["budget"]
    llm = [100 * row["llm"]["passed"] / row["llm"]["total"] for row in rows]
    mcp = [100 * row["mcp"]["passed"] / row["mcp"]["total"] for row in rows]
    seconds = [row["median_ms"] / 1000 for row in rows]
    tokens = [row["median_tokens"] / 1000 for row in rows]
    panels = (
        ("LLM assertions passed", "%", llm, max, None),
        ("MCP assertions passed", "%", mcp, max, None),
        ("Median response time", "Seconds", seconds, min, limits["max_active_ms"] / 1000),
        ("Median token use", "Thousands of tokens", tokens, min, limits["max_tokens"] / 1000),
    )
    styles = {"baseline": ("o", ACCENT), "accepted": ("o", ACCENT),
              "candidate": ("o", "#85817a"), "rejected": ("x", "#85817a")}
    fig, axes = plt.subplots(2, 2, figsize=(10.4, 5.8), facecolor="#ffffff")
    fig.subplots_adjust(left=.10, right=.96, bottom=.115, top=.723, wspace=.35, hspace=.58)
    fig.text(.07, .94, "Coffee Chat skill evaluation", color=INK, fontsize=23, weight="bold")
    attempt_label = "attempt" if len(rows) == 1 else "attempts"
    fig.text(.07, .886, f"Frozen CLI panel  ·  {rows[0]['cases_total']} one-turn cases  ·  {len(rows)} measured {attempt_label}",
             color=MUTED, fontsize=11)
    legend = [
        Line2D([], [], marker="o", linestyle="-", color=ACCENT, label="Baseline and best accepted"),
        Line2D([], [], marker="o", linestyle="none", color="#85817a", label="Candidate"),
        Line2D([], [], marker="x", linestyle="none", color="#85817a", label="Rejected"),
        Line2D([], [], linestyle="--", color="#8f8175", label="Pilot limit"),
    ]
    fig.legend(handles=legend, loc="upper left", bbox_to_anchor=(.064, .853), frameon=False, ncol=4, fontsize=9)

    for ax, (title, unit, values, prefer, limit) in zip(axes.flat, panels):
        ax.set_title(title, loc="left", fontsize=13, weight="bold", color=INK, pad=10)
        ax.set_ylabel(unit, color=MUTED, fontsize=9)
        ax.spines[["top", "right", "left"]].set_visible(False)
        ax.spines["bottom"].set_color("#b5ada6")
        ax.tick_params(axis="both", colors=MUTED, labelsize=9, length=0, pad=5)
        ax.grid(axis="y", color="#ece6df", linewidth=.9)
        ax.set_axisbelow(True)
        ax.set_xlim(numbers[0] - .32, numbers[-1] + .58)
        if len(numbers) <= 8:
            ax.set_xticks(numbers)
        else:
            ax.xaxis.set_major_locator(MaxNLocator(integer=True, nbins=7))
        if limit is not None:
            ax.axhline(limit, color="#8f8175", linestyle="--", linewidth=1)
            ax.set_ylim(0, max(*values, limit) * 1.24)
            ax.yaxis.set_major_locator(MaxNLocator(nbins=4))
        else:
            ax.set_ylim(0, 112)
            ax.set_yticks([0, 25, 50, 75, 100])
        best = list(best_so_far(attempts, values, prefer))
        if len(numbers) > 1:
            ax.step(numbers, best, where="post", color=ACCENT, linewidth=1.7)
        for x, value, attempt in zip(numbers, values, attempts):
            marker, color = styles[attempt["decision"]]
            ax.scatter(x, value, marker=marker, c=color, s=42, zorder=4)
        if len(numbers) == 1:
            label = f"{values[0]:.1f}{'%' if unit == '%' else ''}"
            ax.annotate(label, (numbers[0], values[0]), xytext=(9, 4), textcoords="offset points",
                        color=ACCENT, fontsize=10, weight="bold")
    fig.text(.53, .035, "Skill revision attempt  ·  0 is the baseline", ha="center", color=MUTED, fontsize=10)
    save_chart(fig, output)
    plt.close(fig)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--results", type=Path, default=ATTEMPTS)
    parser.add_argument("--output", type=Path, default=HERE / "progress.svg")
    parser.add_argument("--summary", action="store_true", help="Print measured results without rendering")
    args = parser.parse_args()
    attempts = [attempt for attempt in load_attempts(args.results) if attempt["decision"] != "incomplete"]
    rows = [summarize(attempt["cases"]) for attempt in attempts]
    if args.summary:
        print(json.dumps([{"attempt": attempt["attempt"], **row} for attempt, row in zip(attempts, rows)], indent=2))
    else:
        draw(attempts, rows, args.output)


if __name__ == "__main__":
    main()
