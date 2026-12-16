from backend.app.agent_presenter import format_project_progress, format_spectrum_inventory, format_tool_evidence


def test_formats_projects_without_internal_record_noise() -> None:
    answer = format_tool_evidence([{
        "tool_name": "list_projects",
        "data": [{
            "id": "project-anc2",
            "title": "ANC2 Protein Purification",
            "code": "ANC2-PURIF-2026",
            "status": "active",
            "experiment_count": 17,
            "workflow_count": 2,
            "owner_id": "user-dev-chen",
            "members": [{"email": "chen@nmr-lab.local"}],
        }],
    }])

    assert "I found 1 project:" in answer
    assert "ANC2 Protein Purification (ANC2-PURIF-2026)" in answer
    assert "17 experiments, 2 workflows" in answer
    assert "owner_id" not in answer
    assert "chen@nmr-lab.local" not in answer


def test_formats_nmr_records_with_scientific_units() -> None:
    answer = format_tool_evidence([
        {"tool_name": "list_spectra", "data": [{"name": "ANC2 reference", "experiment_type": "HSQC", "nuclei": ["1H", "15N"], "peak_count": 42}]},
        {"tool_name": "get_residue_shifts", "data": [{"atom_name": "H", "nucleus": "1H", "value_ppm": 8.12}]},
    ])

    assert "ANC2 reference — HSQC, nuclei: 1H, 15N, 42 peaks" in answer
    assert "H (1H): 8.12 ppm" in answer


def test_formats_analysis_summaries_and_empty_results() -> None:
    comparison = format_tool_evidence([{
        "tool_name": "compare_spectra",
        "data": {"matched_shift_count": 6, "reference_only_count": 1, "comparison_only_count": 2},
    }])
    empty = format_tool_evidence([{"tool_name": "find_residue", "data": []}])

    assert comparison == "Spectrum comparison: 6 matched shifts, 1 reference-only, and 2 comparison-only."
    assert empty == "No matching records were found."


def test_omits_empty_auxiliary_results_when_evidence_exists() -> None:
    answer = format_tool_evidence([
        {"tool_name": "list_spectra", "data": [{"name": "ANC2 reference", "experiment_type": "HSQC", "nuclei": ["1H", "15N"], "peak_count": 1}]},
        {"tool_name": "list_samples", "data": []},
    ])

    assert "ANC2 reference" in answer
    assert "No matching records" not in answer


def test_project_progress_uses_the_latest_run_per_workflow():
    workflows = [
        {"id": "one", "title": "First batch", "steps": [{"label": "Template step", "status_template": "complete"}]},
        {"id": "two", "title": "Second batch", "steps": [{"label": "Queue step", "status_template": "pending"}]},
    ]
    older = {
        "title": "Earlier run", "experiment_date": "2026-10-02",
        "workflow_runs": [{"source_workflow_id": "one", "step_runs": [{"label": "Earlier step", "status": "complete"}]}],
    }
    latest = {
        "title": "Latest run", "experiment_date": "2026-10-03",
        "workflow_runs": [{"source_workflow_id": "one", "step_runs": [{"label": "Current step", "status": "running"}]}],
    }

    answer = format_project_progress(workflows, [older, latest])

    assert "**First batch**\n0 of 1 steps complete" in answer
    assert "In progress: Current step" in answer
    assert "Latest experiment: Latest run (2026-10-03)" in answer
    assert "Earlier run" not in answer and "Template step" not in answer
    assert "**Second batch**\n0 of 1 steps complete" in answer
    assert "No experiment run is recorded for this workflow" in answer


def test_spectrum_inventory_reports_absence_and_preserves_acquisition_units():
    empty = format_spectrum_inventory([], "HSQC")
    recorded = format_spectrum_inventory([{
        "name": "Reference acquisition", "experiment_type": "HSQC", "nuclei": ["1H", "15N"],
        "spectrometer_frequency_mhz": 600.13, "temperature_k": 298.15, "peak_count": 42,
    }])

    assert empty == "There were **zero stored HSQC spectra** for me to summarize."
    assert format_spectrum_inventory([]) == "There were **zero stored spectra** for me to summarize."
    assert "600.13 MHz" in recorded
    assert "298.15 K" in recorded
    assert "1H, 15N" in recorded
