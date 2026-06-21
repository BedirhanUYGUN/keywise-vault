"""add_audit_event savunmaci id donusumu.

Gecersiz (UUID olmayan) bir id, audit yazimini -ve onunla birlikte parent
is mutasyonunu- 500 ile cokertmemeli; ham deger metadata'ya yazilir, kolon
None birakilir.
"""

from sqlalchemy import select

from app.db.models import AuditEvent
from app.db.repositories.audit_repo import add_audit_event


class TestAuditHardening:
    def test_gecersiz_target_id_500_atmaz_ham_degeri_metadataya_yazar(self, db):
        # Hata firlatmamali.
        add_audit_event(
            db,
            actor_user_id=None,
            project_slug=None,
            action="secret_revealed",
            target_type="secret",
            target_id="not-a-uuid",
            metadata={"secretName": "X"},
        )
        db.commit()

        event = db.scalar(select(AuditEvent).where(AuditEvent.action == "secret_revealed"))
        assert event is not None
        assert event.target_id is None
        assert event.meta.get("targetIdRaw") == "not-a-uuid"
        # Guvenli metadata korunmus olmali.
        assert event.meta.get("secretName") == "X"
