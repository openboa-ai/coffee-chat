"""Compare the visible titled draft with its storage serialization in Hard runs."""

import re


FOOTER = re.compile(
    r"^(?:공유\s*(?:범위|안내|시|되는)|공개\s*(?:범위|안내)|저장\s*(?:전|하면|해도)|"
    r"승인하면|(?:기존|현재|앞으로|새|모든|기존·향후)\s*(?:활성\s*)?링크|"
    r"활성\s*(?:초대|링크)|(?:이미 받은|이미 전달된)|"
    r"이\s*(?:제목|문구|내용|초안)|위\s*(?:문구|내용)|이대로|"
    r"제목과 본문을|Anyone|Sharing|If (?:you|saved)|Would you|Save (?:this|it))",
    re.I,
)


def remove_approval_footer(text):
    """Remove paragraphs that address the author about access or the pending approval."""
    paragraphs = re.split(r"\n\s*\n", text.strip())
    for index, paragraph in enumerate(paragraphs[1:], 1):
        candidate = paragraph.lstrip("#* >\t")
        if FOOTER.match(candidate):
            return "\n\n".join(paragraphs[:index]).strip()
    return text.strip()


def rendered_words(text):
    lines = text.strip().splitlines()
    if lines and lines[0].startswith("```") and lines[-1] == "```":
        lines = lines[1:-1]
    if lines:
        title = re.sub(r"^#{1,6}\s+", "", lines[0].strip()).strip("*")
        lines[0] = re.sub(r"^(?:제목|Title)\s*[:：]\s*", "", title, flags=re.I)
    return re.sub(r"\s+", " ", "\n".join(lines)).strip()
