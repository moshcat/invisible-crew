from __future__ import annotations

import asyncio
import string
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory

from hypothesis import given, settings
from hypothesis import strategies as st

from invisible_crew.agent import FakeAgentGateway
from invisible_crew.clock import FixedClock
from invisible_crew.concierge import ConciergeService
from invisible_crew.crew import Crew, CrewLoader
from invisible_crew.models.concierge import AnswerResponse, ForwardedResponse
from invisible_crew.quotes import quote_in_document
from invisible_crew.store import SqliteStore

ROOT = Path(__file__).resolve().parents[2]
SLUG = 'quote-gate-event'
BASE_CREW = CrewLoader().load(ROOT / 'apps' / 'study-crew')
_TEXT_ALPHABET = string.ascii_letters + string.digits + ' \t\n.,:;!?-_/'
_MUTATION = '\x00'


@st.composite
def documents_with_quotes(draw: st.DrawFn) -> tuple[str, str, str]:
    document = draw(st.text(alphabet=_TEXT_ALPHABET, min_size=1, max_size=200))
    start = draw(st.integers(min_value=0, max_value=len(document) - 1))
    end = draw(st.integers(min_value=start + 1, max_value=len(document)))
    quote = document[start:end]
    mutation_index = draw(st.integers(min_value=0, max_value=len(quote) - 1))
    mutated_quote = (
        quote[:mutation_index] + _MUTATION + quote[mutation_index + 1 :]
    )
    return document, quote, mutated_quote


def _crew_for_document(root: Path, document_name: str) -> Crew:
    assert BASE_CREW.concierge is not None
    concierge = BASE_CREW.concierge.model_copy(
        update={'docs': [document_name], 'faq': None}
    )
    return BASE_CREW.model_copy(update={'root': root, 'concierge': concierge})


def _answer(quote: str) -> dict[str, object]:
    return {
        'kind': 'answer',
        'answer': 'Grounded answer.',
        'document': 'source.md',
        'section': 'Generated source',
        'quote': quote,
    }


def _insert_event(store: SqliteStore) -> None:
    store.execute(
        'INSERT INTO events (slug, kind, status, revision, json) '
        "VALUES (?, 'series', 'confirmed', 1, '{}')",
        (SLUG,),
    )


# **Feature: core, Property 8: Concierge answers only when the quote is verbatim in the source**
# **Validates: Requirements 9.5, 9.6, 9.17**
@settings(max_examples=100, deadline=None)
@given(case=documents_with_quotes())
def test_concierge_answers_only_for_verbatim_source_quotes(
    case: tuple[str, str, str],
) -> None:
    document, quote, mutated_quote = case

    assert quote_in_document(quote, document)
    assert not quote_in_document(mutated_quote, document)

    with TemporaryDirectory() as directory:
        root = Path(directory)
        (root / 'source.md').write_text(document, encoding='utf-8')
        store = SqliteStore(':memory:')
        try:
            _insert_event(store)
            agent = FakeAgentGateway()
            agent.add_response('concierge', 'verbatim question', _answer(quote))
            agent.add_response(
                'concierge',
                'mutated question',
                _answer(mutated_quote),
            )
            service = ConciergeService(
                store=store,
                crew=_crew_for_document(root, 'source.md'),
                clock=FixedClock(
                    datetime(2027, 1, 1, 9, 0, tzinfo=timezone.utc)
                ),
                agent=agent,
            )

            accepted = asyncio.run(
                service.ask(
                    SLUG,
                    'verbatim question',
                    'en',
                    'accepted-client',
                )
            )
            rejected = asyncio.run(
                service.ask(
                    SLUG,
                    'mutated question',
                    'en',
                    'rejected-client',
                )
            )

            assert isinstance(accepted, AnswerResponse)
            assert accepted.source.kind == 'document'
            assert accepted.source.quote == quote
            assert isinstance(rejected, ForwardedResponse)
            assert len(agent.calls) == 2
        finally:
            store.close()
