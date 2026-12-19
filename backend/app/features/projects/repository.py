PROJECT_TEMPLATES: dict[str, dict] = {
    "youtube": {
        "id": "youtube",
        "label": "YouTube Video Studio",
        "description": "Pre-organized folders for scripts, prompts, videos, audio, thumbnails, subtitles, and exports.",
        "folders": [
            "01_Scripts_and_Prompts",
            "02_Videos",
            "02_Videos/Raw",
            "02_Videos/B-Roll",
            "02_Videos/Downloads",
            "03_Audio",
            "03_Audio/Voiceover",
            "03_Audio/Music",
            "03_Audio/SFX",
            "04_Images_and_Thumbnails",
            "04_Images_and_Thumbnails/Thumbnails",
            "04_Images_and_Thumbnails/Assets",
            "04_Images_and_Thumbnails/Licensed_Assets",
            "04_Images_and_Thumbnails/Licensed_Assets/license_proof",
            "05_Subtitles",
            "06_Exports",
        ],
        "files": {
            "01_Scripts_and_Prompts/script.md": "# Video Script\n\n## Hook\n\n## Main Content\n\n## Outro / CTA\n",
            "01_Scripts_and_Prompts/prompts.txt": "# AI Prompts, Titles & Description Notes\n",
        },
    },
    "empty": {
        "id": "empty",
        "label": "Empty Project",
        "description": "Start with a blank project folder and create your own structure.",
        "folders": [],
        "files": {},
    },
}


def list_templates() -> list[dict]:
    return [
        {
            "id": tpl["id"],
            "label": tpl["label"],
            "description": tpl["description"],
            "folders": tpl["folders"],
        }
        for tpl in PROJECT_TEMPLATES.values()
    ]


def get_template(template_key: str) -> dict | None:
    return PROJECT_TEMPLATES.get((template_key or "").strip().lower())
