require 'json'
require 'googleauth'
require 'google/apis/androidpublisher_v3'

module AndroidRelease
  PACKAGE = 'tech.panghuli.googlefimonitor'.freeze
  SCOPE = 'https://www.googleapis.com/auth/androidpublisher'.freeze

  def self.identity(env = ENV)
    version = env.fetch('ANDROID_VERSION')
    code = env.fetch('ANDROID_VERSION_CODE')
    raise ArgumentError, 'Invalid explicit Android version' unless version.match?(/\A\d+\.\d+\.\d+\z/) && code.match?(/\A[1-9]\d*\z/) && code.to_i <= 2_100_000_000
    [version, code.to_i]
  end

  def self.client
    path = ENV.fetch('GOOGLE_APPLICATION_CREDENTIALS')
    raise ArgumentError, 'Credentials must be a private file' unless File.file?(path) && (File.stat(path).mode & 0o077).zero?
    raise ArgumentError, 'Use keyless workload identity credentials' unless JSON.parse(File.read(path))['type'] == 'external_account'
    api = Google::Apis::AndroidpublisherV3::AndroidPublisherService.new
    api.authorization = Google::Auth.get_application_default(SCOPE)
    api.client_options.open_timeout_sec = 30
    api.client_options.read_timeout_sec = 120
    api
  end

  def self.releases(track)
    raise ArgumentError, 'Track must be internal, alpha, beta or production' unless %w[internal alpha beta production].include?(track)
    api = client
    parent = "applications/#{PACKAGE}/tracks/#{track}"
    api.list_application_track_releases(parent).to_h
  end

  def self.exact_release!(receipt, code)
    release = (receipt[:releases] || []).find { |item| (item[:active_artifacts] || []).any? { |artifact| artifact[:version_code].to_i == code } }
    raise ArgumentError, "Google Play did not return version code #{code}" unless release
    raise ArgumentError, "Release is #{release[:release_lifecycle_state]}" if %w[DRAFT NOT_APPROVED].include?(release[:release_lifecycle_state])
    release
  end

  # Google otherwise cancels an active review; Supply 2.242.0 does not expose this guard.
  module PreserveReview
    def commit_edit(package_name, edit_id, **options, &block)
      super(package_name, edit_id, **options.merge(changes_in_review_behavior: 'ERROR_IF_IN_REVIEW'), &block)
    end
  end
end
Google::Apis::AndroidpublisherV3::AndroidPublisherService.prepend(AndroidRelease::PreserveReview)
