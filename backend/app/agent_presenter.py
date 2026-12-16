"""Deterministic, evidence-only summaries for agent tool results."""
from __future__ import annotations

from typing import Any


def _items(data: Any) -> list[dict[str, Any]]:
    if isinstance(data, list):
        return [item for item in data if isinstance(item, dict)]
    return [data] if isinstance(data, dict) else []


def _value(value: Any, fallback: str = "not recorded") -> str:
    if value is None or value == "" or value == []:
        return fallback
    if isinstance(value, list):
        return ", ".join(str(item) for item in value)
    return str(value)


def _heading(noun: str, count: int) -> str:
    return f"I found {count} {noun if count == 1 else noun + 's'}:"


def _step_progress(steps: list[dict[str, Any]], status_key: str) -> str:
    if not steps:
        return "No steps are recorded."

    complete = [step for step in steps if step.get(status_key) == "complete"]
    detail = [f"{len(complete)} of {len(steps)} steps complete ({round(100 * len(complete) / len(steps))}%)."]
    if complete:
        detail.append(f"Last completed step: {_value(complete[-1].get('label'))}.")
    for statuses, label in (
        ({"error", "blocked"}, "Needs attention"),
        ({"running"}, "In progress"),
        ({"pending", "planned"}, "Next recorded step"),
    ):
        current = next((step for step in steps if step.get(status_key) in statuses), None)
        if current:
            detail.append(f"{label}: {_value(current.get('label'))}.")
            break
    return " ".join(detail)


def format_project_progress(workflows: list[dict[str, Any]], experiments: list[dict[str, Any]]) -> str:
    """Prefer the latest recorded run per workflow, with a labeled workflow-status fallback."""
    latest_runs: dict[str, tuple[dict, dict]] = {}
    recent = sorted(experiments, key=lambda item: (item.get("experiment_date") or "", item.get("created_at") or ""), reverse=True)
    for experiment in recent:
        for workflow_run in _items(experiment.get("workflow_runs")):
            source = workflow_run.get("source_workflow_id")
            if source:
                latest_runs.setdefault(source, (experiment, workflow_run))

    lines = []
    if not experiments:
        lines.append("No experiment runs are logged for this project. Here is the progress recorded on the workflows.")
    for workflow in workflows:
        title = workflow.get("title") or "Untitled workflow"
        match = latest_runs.get(workflow["id"])
        if match:
            experiment, workflow_run = match
            progress = _step_progress(_items(workflow_run.get("step_runs")), "status")
            run_label = _value(experiment.get("title"), "untitled experiment")
            date = experiment.get("experiment_date")
            source = f"Latest experiment: {run_label}" + (f" ({date})" if date else "") + "."
        else:
            progress = _step_progress(_items(workflow.get("steps")), "status_template")
            source = "Workflow status. No experiment run is recorded for this workflow." if experiments else ""
        lines.append(f"**{title}**\n{progress}" + (f" {source}" if source else ""))
    return "\n\n".join(lines)


def format_spectrum_inventory(records: list[dict[str, Any]], experiment_type: str | None = None) -> str:
    if not records:
        kind = f"{experiment_type} " if experiment_type else ""
        return f"No stored {kind}spectra matched this lookup. There is no acquisition metadata to summarize."
    return _format_records("list_spectra", records)


def _format_records(tool_name: str, data: Any) -> str:
    records = _items(data)
    if not records:
        return "No matching records were found."

    if tool_name in {"get_project", "list_projects"}:
        lines = [f"- {item.get('title', 'Untitled project')} ({_value(item.get('code'))}) — {_value(item.get('status'))}; {item.get('experiment_count', 0)} experiments, {item.get('workflow_count', 0)} workflows" for item in records]
        return "\n".join([_heading("project", len(records)), *lines])
    if tool_name in {"get_workflow", "list_workflows"}:
        lines = [f"- {item.get('title', 'Untitled workflow')} — {_value(item.get('library_state'))}; version {item.get('version', '?')}, {len(item.get('steps') or [])} steps" for item in records]
        return "\n".join([_heading("workflow", len(records)), *lines])
    if tool_name in {"get_experiment", "list_experiments", "search_experiment_notes"}:
        lines = [f"- {item.get('title', 'Untitled experiment')} — {_value(item.get('experiment_date'))}; {_value(item.get('status'))}" + (f". Notes: {item['notes']}" if item.get("notes") else "") for item in records]
        return "\n".join([_heading("experiment", len(records)), *lines])
    if tool_name == "get_experiment_run_step":
        item = records[0]
        return f"Experiment step: {item.get('label', 'Untitled step')} — {_value(item.get('status'))}; order {item.get('order_index', '?')}."
    if tool_name in {"get_sample", "list_samples"}:
        lines = []
        for item in records:
            concentration = ""
            if item.get("concentration_value") is not None:
                concentration = f"; {item['concentration_value']} {_value(item.get('concentration_unit'), '')}".rstrip()
            ph = f"; pH {item['ph']}" if item.get("ph") is not None else ""
            lines.append(f"- {item.get('name', 'Unnamed sample')} — {_value(item.get('sample_type'))}{concentration}{ph}; {_value(item.get('status'))}")
        return "\n".join([_heading("sample", len(records)), *lines])
    if tool_name in {"get_protein", "list_proteins"}:
        lines = [f"- {item.get('name', 'Unnamed protein')}" + (f" ({item['construct_name']})" if item.get("construct_name") else "") + f" — {item.get('residue_count', 0)} stored residues; labels: {_value(item.get('isotope_labels'), 'none')}" for item in records]
        return "\n".join([_heading("protein", len(records)), *lines])
    if tool_name in {"get_ligand", "list_ligands"}:
        lines = [f"- {item.get('name', 'Unnamed ligand')} — identifier: {_value(item.get('identifier'))}; formula: {_value(item.get('molecular_formula'))}" for item in records]
        return "\n".join([_heading("ligand", len(records)), *lines])
    if tool_name in {"get_spectrum", "list_spectra"}:
        lines = []
        for item in records:
            frequency = item.get("spectrometer_frequency_mhz")
            temperature = item.get("temperature_k")
            details = [
                _value(item.get("experiment_type")),
                f"nuclei: {_value(item.get('nuclei'))}",
                f"{item.get('peak_count', 0)} peaks",
            ]
            if frequency is not None:
                details.append(f"{frequency:g} MHz")
            if temperature is not None:
                details.append(f"{temperature:g} K")
            lines.append(f"- {item.get('name', 'Unnamed spectrum')} — " + ", ".join(details))
        return "\n".join([_heading("spectrum", len(records)), *lines])
    if tool_name in {"get_peak", "list_peaks"}:
        lines = [f"- {item.get('label') or item.get('id', 'Unlabelled peak')} — {_value(item.get('positions_ppm'))} ppm; {item.get('assignment_count', 0)} assignments" for item in records]
        return "\n".join([_heading("peak", len(records)), *lines])
    if tool_name == "get_peak_assignments":
        lines = [f"- Residue {item.get('residue_id', 'unknown')}: {_value(item.get('atom_names'))} — {_value(item.get('status'))}" + (f" ({round(item['confidence'] * 100)}% confidence)" if item.get("confidence") is not None else "") for item in records]
        return "\n".join([_heading("assignment", len(records)), *lines])
    if tool_name == "find_residue":
        lines = [f"- {item.get('one_letter_code', '?')}{item.get('sequence_number', '?')} ({_value(item.get('residue_name'))})" for item in records]
        return "\n".join([_heading("residue", len(records)), *lines])
    if tool_name == "get_residue_shifts":
        lines = [f"- {item.get('atom_name', '?')} ({item.get('nucleus', '?')}): {item.get('value_ppm', '?')} ppm" for item in records]
        return "\n".join([_heading("chemical shift", len(records)), *lines])
    if tool_name == "compare_spectra":
        item = records[0]
        return f"Spectrum comparison: {item.get('matched_shift_count', 0)} matched shifts, {item.get('reference_only_count', 0)} reference-only, and {item.get('comparison_only_count', 0)} comparison-only."
    if tool_name == "calculate_chemical_shift_perturbation":
        item = records[0]
        lines = [f"- {entry.get('residue_name', '?')}{entry.get('sequence_number', '?')}: {entry.get('perturbation_ppm', '?')} ppm" for entry in (item.get("residues") or [])[:20]]
        return "\n".join([f"Chemical-shift perturbation results for {item.get('residue_count', len(lines))} residues:", *lines])
    if tool_name == "list_chat_channels":
        lines = [f"- #{item.get('name', 'unnamed')} — {item.get('message_count', 0)} messages" for item in records]
        return "\n".join([_heading("channel", len(records)), *lines])
    if tool_name == "list_channel_messages":
        lines = [f"- {_value(item.get('author_display_name'), 'Unknown author')}: {item.get('body', '')}" for item in records]
        return "\n".join([_heading("message", len(records)), *lines])

    labels = [item.get("title") or item.get("name") or item.get("label") or item.get("id") for item in records]
    return "Retrieved records:\n" + "\n".join(f"- {_value(label)}" for label in labels)


def format_tool_evidence(results: list[dict[str, Any]]) -> str:
    """Summarize only data present in successful, audited tool results."""
    nonempty = [result for result in results if result.get("data") not in (None, [], {})]
    visible = nonempty or results
    sections = [_format_records(result.get("tool_name", ""), result.get("data")) for result in visible]
    return "\n\n".join(section for section in sections if section)
