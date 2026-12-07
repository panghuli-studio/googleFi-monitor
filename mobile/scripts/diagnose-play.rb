require_relative '../fastlane/android_release'

api = AndroidRelease.client
edit_id = nil
committed = false
phase = 'insert'
begin
  edit_id = api.insert_edit(AndroidRelease::PACKAGE, Google::Apis::AndroidpublisherV3::AppEdit.new).id
  puts JSON.generate(phase: phase, result: 'ok')
  phase = 'validate'
  api.validate_edit(AndroidRelease::PACKAGE, edit_id)
  puts JSON.generate(phase: phase, result: 'ok')
  phase = 'commit'
  api.commit_edit(AndroidRelease::PACKAGE, edit_id, changes_not_sent_for_review: false)
  committed = true
  puts JSON.generate(phase: phase, result: 'ok')
rescue Google::Apis::Error => error
  body = JSON.parse(error.body || '{}') rescue {}
  detail = body.fetch('error', {}).slice('code', 'message', 'status', 'errors', 'details')
  puts JSON.pretty_generate(phase: phase, http_status: error.status_code, error: detail)
  exit 1
ensure
  api.delete_edit(AndroidRelease::PACKAGE, edit_id) if edit_id && !committed
end
