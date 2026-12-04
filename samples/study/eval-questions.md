# Evaluation questions: study-crew concierge

Sources: `silabus.md`, `roster-mentor.md`, `info-teknis.md`.

| # | Question | Expected | Source |
|---|---|---|---|
| 1 | Minggu ini belajar apa? (asked on 22 Jan 2027) | Minggu 3, DOM dan fetch API, Sabtu 23 Jan 09:00 | Silabus |
| 2 | Pertemuan 5 jadi kapan? | Minggu, 7 Feb 2027, 09:00–11:30 (dipindah dari Sabtu 6 Feb) | Silabus, catatan |
| 3 | Deadline PR minggu 2 kapan? | Kamis, 21 Jan 2027, 23:59 | Silabus |
| 4 | Perlu install apa sebelum datang? | Chrome/Firefox, VS Code, Node.js 20+ | Info Teknis |
| 5 | Dapat sertifikat nggak? | Ya, jika hadir minimal 5 dari 6 dan mengumpulkan mini project | Silabus, Sertifikat |
| 6 | Is there WiFi? | Yes, "ITNR-Lab", password at check-in (answer in English) | Info Teknis |
| 7 | Ada rekaman kalau saya nggak datang? | Tidak ada rekaman; materi di repo kelas | Info Teknis |
| 8 | Boleh bawa teman yang belum daftar? | Not in the documents → forward to organizers | - |
| 9 | Siapa mentor minggu 5? | Putu Ardana, Minggu 7 Feb 2027 (pertemuan dipindah) | Roster |

## Roster test cases
Expected rotation (see `roster-mentor.md`): Putu, Made, Rizky, Nadia, Putu, Made. Counts 2/2/1/1, balanced.
- Nobody is assigned on a date they are unavailable: Nadia not on 9 Jan, Putu not on 23 Jan, Rizky not on 7 Feb.
- Valid swap: 16 Jan (Made) and 30 Jan (Nadia) → Nadia on 16 Jan, Made on 30 Jan. Counts unchanged.
- Rejected swap: 23 Jan (Rizky) and 7 Feb (Putu) → `member_unavailable`, because Putu cannot attend 23 Jan (and Rizky cannot attend 7 Feb).
- Moving week 5 back onto a date in someone's `unavailable` list must reassign that week.
