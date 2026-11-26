-- Select Area in the Tool Chest (founder 2026-11-26): a tool made from a
-- pasted part of a drawing keeps that part's PDF next to its picture, at
-- `<owner_id>/<tool_set_id>/<tool_id>.pdf`, so it is placed vector, as it was
-- copied. The bucket takes PDFs too; its size limit (8 MB) and policies
-- (owner only, under one of their sets; company readers) are unchanged.

update storage.buckets
  set allowed_mime_types = array['image/png', 'image/jpeg', 'application/pdf']
  where id = 'tool-assets';
