"""Compare evidence availability and generation time on the same real question."""

import json
import time

from app import agent


def run():
    task = agent.Input(topic="Solar energy", lang="en", mode="standard").model_dump()
    start = time.monotonic()
    direct, tokens = agent.llm(
        "Describe solar energy in a sentence.",
        {
            "type": "object",
            "properties": {"text": {"type": "string"}},
            "required": ["text"],
        },
    )
    rows = [
        {
            "method": "direct",
            "seconds": round(time.monotonic() - start, 2),
            "tokens": tokens,
            "sources": 0,
            "quotes": 0,
            "generated": bool(direct.get("text")),
        }
    ]
    for method in ["single", "workflow"]:
        start = time.monotonic()
        if method == "single":
            state = {**task, "sources": agent.lookup("en", task["topic"])}
            state.update(agent.check(state))
            state.update(agent.write(state))
            state.update(agent.review(state))
        else:
            state = agent.graph().invoke(task)
        rows.append(
            {
                "method": method,
                "seconds": round(time.monotonic() - start, 2),
                "tokens": state.get("tokens", 0),
                "sources": len(state["sources"]),
                "quotes": len(state["claims"]),
                "generated": bool(state.get("summary")),
                "warnings": state.get("warnings", []),
            }
        )
    print(json.dumps(rows, indent=2))


if __name__ == "__main__":
    run()
