"""Live controlled retrieval benchmark. Fetch introductions in small batches."""

import json
import time

import httpx

from app.agent import HEADERS, check, review

topics = """Solar energy|Wind power|Hydropower|Geothermal energy|Nuclear power|Hydrogen|Lithium|Graphene|Electric vehicle|Battery
Machine learning|Neural network|Deep learning|Artificial intelligence|Computer vision|Natural language processing|Reinforcement learning|Transformer (deep learning architecture)|Large language model|Information retrieval
Asteroid|Black hole|Neutron star|Earth|Venus|Mars|Saturn|Jupiter|Milky Way|Galaxy
Ocean|Glacier|Volcano|Earthquake|Desert|Rainforest|Lake|River|Mountain|Plate tectonics
Python (programming language)|JavaScript|TypeScript|PostgreSQL|Database|Operating system|Compiler|Algorithm|Data structure|Computer network""".replace(
    "\n", "|"
).split("|")


def run():
    rows = []
    for i in range(0, len(topics), 5):
        group = topics[i : i + 5]
        r = httpx.get(
            "https://en.wikipedia.org/w/api.php",
            params={
                "action": "query",
                "prop": "extracts",
                "titles": "|".join(group),
                "explaintext": 1,
                "exintro": 1,
                "exlimit": 5,
                "format": "json",
            },
            headers=HEADERS,
            timeout=35,
        )
        r.raise_for_status()
        pages = {
            v["title"]: v.get("extract", "")[:2000]
            for v in r.json()["query"]["pages"].values()
        }
        for topic in group:
            s = {
                "topic": topic,
                "sources": [{"body": pages.get(topic, "")}],
                "calls": [],
            }
            s.update(check(s))
            review(s)
            rows.append(
                {
                    "title": topic,
                    "available": bool(pages.get(topic)),
                    "exact_quote": bool(s["claims"]),
                }
            )
        time.sleep(0.7)
    print(
        json.dumps(
            {
                "tasks": len(rows),
                "available": sum(x["available"] for x in rows),
                "extracted": sum(x["exact_quote"] for x in rows),
                "items": rows,
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    run()
