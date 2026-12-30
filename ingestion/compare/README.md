# Compare with SFU's Academic Progress Report

Runs the app's own rules on your transcript, on your computer, so you can hold the answer against SFU's. From `ingestion`, with its venv on:

```
pip install -r requirements-compare.txt
python -m pages 2027/spring
python -m compare transcript.pdf progress-report.pdf
```

Add `--programs sfu-major bus-major bus-hr` for another program. The names are the files in `programs/drafts/2027-spring`.

- It needs the **unofficial transcript** from goSFU, then the **Academic Progress Report**. The report is only read for which courses your test and transfer credit stands for. What it says about each requirement you compare by eye.
- Open `out/compare/report.html`, pick what SFU says for each requirement, and copy the result. The copied text has no courses or grades. Everything else in `out/compare` is private: never commit or share it.
- **"We say done, SFU says not" is the one that matters.** Any of those blocks publishing.
- It asks SFU's public course list for each course's labels in the term it was taken. Nothing else leaves the computer.
- It uses the drafts in the repo, not the database.
