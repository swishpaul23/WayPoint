class TranscriptError(Exception):
    """Carries a fixed code only, so transcript contents can never reach a log through an error."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code
