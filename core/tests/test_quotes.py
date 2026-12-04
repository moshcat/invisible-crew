from invisible_crew.quotes import quote_in_document


def test_quote_matches_exact_document_substring() -> None:
    document = "Pembukaan\nvisi dan misi: 7 menit per pasangan calon;\nPenutup"

    assert quote_in_document(
        "visi dan misi: 7 menit per pasangan calon;", document
    )


def test_quote_matches_after_line_ending_normalization_only() -> None:
    document = "baris satu\nbaris dua\nbaris tiga"

    assert quote_in_document("baris satu\r\nbaris dua", document)
    assert quote_in_document("baris dua\rbaris tiga", document)


def test_quote_rejects_near_misses_without_other_normalization() -> None:
    document = "Visi  dan misi:\t7 menit"

    assert not quote_in_document("visi  dan misi:\t7 menit", document)
    assert not quote_in_document("Visi dan misi:\t7 menit", document)
    assert not quote_in_document("Visi  dan misi: 7 menit", document)
